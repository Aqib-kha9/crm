import { NextRequest } from "next/server";
import { z } from "zod";
import mongoose from "mongoose";
import { requireAdmin } from "@/lib/auth";
import { Candidate, CANDIDATE_STATUSES } from "@/models/Candidate";
import { UploadBatch, IUploadErrorItem } from "@/models/UploadBatch";
import { LeadTransfer } from "@/models/LeadTransfer";
import { getLocalDateKey } from "@/lib/geo";
import { ok, fail, handleApiError, normalizePhone } from "@/lib/api-response";

const rowSchema = z.object({
  rowNumber: z.number().optional(),
  name: z.string().optional(),
  phone: z.union([z.string(), z.number()]).optional(),
  alternatePhone: z.union([z.string(), z.number()]).optional(),
  email: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  source: z.string().optional(),
  productType: z.string().optional(),
  requestedAmount: z.union([z.number(), z.string()]).optional(),
  status: z.string().optional(),
  notes: z.string().optional(),
});

const bulkSchema = z.object({
  batchId: z.string().optional(),
  batchName: z.string().min(1).default("Excel Bulk Import"),
  fileName: z.string().min(1).default("upload.xlsx"),
  monthKey: z.string().optional(),
  allocationMode: z
    .enum(["unassigned", "round_robin", "specific_employee"])
    .default("unassigned"),
  targetEmployeeIds: z.array(z.string()).default([]),
  rows: z.array(rowSchema).min(1).max(2000),
  isFinalChunk: z.boolean().default(true),
});

/**
 * Chunked bulk upload endpoint designed for Vercel serverless limits:
 * Accepts up to 2,000 rows per chunk (so 10,000+ rows finish cleanly in 5-10 chunks
 * with real-time progress tracking and zero 4.5MB body or timeout errors).
 */
export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAdmin(req);
    const body = bulkSchema.parse(await req.json());
    const monthKey = body.monthKey || getLocalDateKey().slice(0, 7);

    const validEmployeeIds = body.targetEmployeeIds.filter((id) =>
      mongoose.Types.ObjectId.isValid(id)
    );

    if (
      body.allocationMode !== "unassigned" &&
      validEmployeeIds.length === 0
    ) {
      return fail(
        "Please select at least one employee for lead allocation",
        400
      );
    }

    let batch = body.batchId
      ? await UploadBatch.findById(body.batchId)
      : null;

    if (!batch) {
      batch = await UploadBatch.create({
        batchName: body.batchName,
        fileName: body.fileName,
        monthKey,
        uploadedBy: user._id,
        totalRows: 0,
        insertedCount: 0,
        duplicateCount: 0,
        errorCount: 0,
        status: "processing",
        allocationMode: body.allocationMode,
        targetEmployeeIds: validEmployeeIds.map(
          (id) => new mongoose.Types.ObjectId(id)
        ),
        importErrors: [],
      });
    }

    const chunkErrors: IUploadErrorItem[] = [];
    const seenPhonesInChunk = new Set<string>();
    const preparedRows: Array<{
      rowNumber: number;
      name: string;
      phone: string;
      alternatePhone: string;
      email: string;
      city: string;
      state: string;
      source: string;
      productType: string;
      requestedAmount: number;
      status: (typeof CANDIDATE_STATUSES)[number];
      notes: string;
    }> = [];

    for (let idx = 0; idx < body.rows.length; idx++) {
      const r = body.rows[idx];
      const rowNumber = r.rowNumber ?? idx + 1;
      const name = String(r.name || "").trim();
      const phone = normalizePhone(String(r.phone || ""));

      if (!name || phone.length < 10) {
        chunkErrors.push({
          rowNumber,
          phone: String(r.phone || ""),
          name,
          reason: !name
            ? "Missing candidate name"
            : "Invalid phone number (fewer than 10 digits)",
        });
        continue;
      }

      if (seenPhonesInChunk.has(phone)) {
        chunkErrors.push({
          rowNumber,
          phone,
          name,
          reason: "Duplicate phone number within uploaded file",
        });
        continue;
      }
      seenPhonesInChunk.add(phone);

      const rawStatus = String(r.status || "New").trim();
      const matchedStatus = CANDIDATE_STATUSES.includes(
        rawStatus as (typeof CANDIDATE_STATUSES)[number]
      )
        ? (rawStatus as (typeof CANDIDATE_STATUSES)[number])
        : "New";

      const amountNum = Number(
        String(r.requestedAmount ?? 0).replace(/[^0-9.]/g, "")
      );

      preparedRows.push({
        rowNumber,
        name,
        phone,
        alternatePhone: r.alternatePhone
          ? normalizePhone(String(r.alternatePhone))
          : "",
        email: String(r.email || "").trim().toLowerCase(),
        city: String(r.city || "").trim(),
        state: String(r.state || "").trim(),
        source: String(r.source || "Excel Upload").trim(),
        productType: String(r.productType || "Personal Loan").trim(),
        requestedAmount: Number.isFinite(amountNum) ? amountNum : 0,
        status: matchedStatus,
        notes: String(r.notes || "").trim(),
      });
    }

    // Fast DB duplicate lookup using indexed phone field
    const candidatePhones = preparedRows.map((p) => p.phone);
    const existingDocs = await Candidate.find({
      phone: { $in: candidatePhones },
    })
      .select("phone")
      .lean();
    const existingPhoneSet = new Set(existingDocs.map((d) => d.phone));

    const toInsert: Array<Record<string, unknown>> = [];
    let chunkDuplicates = 0;

    // Count existing duplicates within chunk too
    for (const e of chunkErrors) {
      if (e.reason.includes("Duplicate")) chunkDuplicates++;
    }

    let rrIndex = batch.insertedCount;
    for (const row of preparedRows) {
      if (existingPhoneSet.has(row.phone)) {
        chunkDuplicates++;
        chunkErrors.push({
          rowNumber: row.rowNumber,
          phone: row.phone,
          name: row.name,
          reason: "Duplicate phone number already exists in CRM database",
        });
        continue;
      }

      let assignedTo: mongoose.Types.ObjectId | null = null;
      if (
        body.allocationMode === "specific_employee" &&
        validEmployeeIds.length > 0
      ) {
        assignedTo = new mongoose.Types.ObjectId(validEmployeeIds[0]);
      } else if (
        body.allocationMode === "round_robin" &&
        validEmployeeIds.length > 0
      ) {
        const empId = validEmployeeIds[rrIndex % validEmployeeIds.length];
        assignedTo = new mongoose.Types.ObjectId(empId);
        rrIndex++;
      }

      toInsert.push({
        name: row.name,
        phone: row.phone,
        alternatePhone: row.alternatePhone,
        email: row.email,
        city: row.city,
        state: row.state,
        source: row.source,
        productType: row.productType,
        requestedAmount: row.requestedAmount,
        status: row.status,
        assignedTo,
        uploadBatchId: batch._id,
        monthKey,
        notes: row.notes,
        createdBy: user._id,
      });
    }

    let insertedDocs: Array<{ _id: mongoose.Types.ObjectId; assignedTo?: mongoose.Types.ObjectId | null; status: string }> = [];
    if (toInsert.length > 0) {
      try {
        insertedDocs = await Candidate.insertMany(toInsert, { ordered: false });
      } catch (bulkErr: unknown) {
        // Handle partial BulkWriteError gracefully (e.g. concurrent duplicate phone)
        const errObj = bulkErr as {
          insertedDocs?: typeof insertedDocs;
          writeErrors?: Array<{ index: number; errmsg?: string }>;
        };
        insertedDocs = errObj.insertedDocs || [];
        for (const we of errObj.writeErrors || []) {
          chunkDuplicates++;
          const failedRow = toInsert[we.index];
          chunkErrors.push({
            rowNumber: 0,
            phone: String(failedRow?.phone || ""),
            name: String(failedRow?.name || ""),
            reason: "Duplicate phone number detected during concurrent insert",
          });
        }
      }
      const transferDocs = insertedDocs
        .filter((d) => d.assignedTo)
        .map((d) => ({
          candidateId: d._id,
          fromEmployeeId: null,
          toEmployeeId: d.assignedTo,
          transferredBy: user._id,
          reason: `Bulk upload batch: ${batch.batchName}`,
          transferType: "initial_allocation",
          previousStatus: d.status,
        }));
      if (transferDocs.length > 0) {
        await LeadTransfer.insertMany(transferDocs, { ordered: false });
      }
    }

    const totalErrorsInChunk = chunkErrors.length;
    batch.totalRows += body.rows.length;
    batch.insertedCount += insertedDocs.length;
    batch.duplicateCount += chunkDuplicates;
    batch.errorCount += totalErrorsInChunk - chunkDuplicates;

    // Cap stored error rows at 500 per batch doc to keep MongoDB document light
    if (batch.importErrors.length < 500 && chunkErrors.length > 0) {
      const space = 500 - batch.importErrors.length;
      batch.importErrors.push(...chunkErrors.slice(0, space));
    }

    if (body.isFinalChunk) {
      batch.status =
        batch.insertedCount === 0 && batch.totalRows > 0
          ? "failed"
          : batch.importErrors.length > 0
            ? "partial"
            : "completed";
    }

    await batch.save();

    return ok({
      batchId: String(batch._id),
      chunkSummary: {
        processed: body.rows.length,
        inserted: insertedDocs.length,
        duplicates: chunkDuplicates,
        errors: totalErrorsInChunk - chunkDuplicates,
      },
      batchTotals: {
        totalRows: batch.totalRows,
        insertedCount: batch.insertedCount,
        duplicateCount: batch.duplicateCount,
        errorCount: batch.errorCount,
        status: batch.status,
      },
      errorsSample: chunkErrors.slice(0, 50),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
