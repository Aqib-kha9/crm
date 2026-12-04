import { NextRequest } from "next/server";
import { z } from "zod";
import mongoose from "mongoose";
import { requireAuth, requireAdmin } from "@/lib/auth";
import { Candidate, CANDIDATE_STATUSES } from "@/models/Candidate";
import { LeadTransfer } from "@/models/LeadTransfer";
import { UploadBatch } from "@/models/UploadBatch";
import { User } from "@/models/User";
import { getLocalDateKey } from "@/lib/geo";
import {
  buildCandidateFilter,
  cascadeDeleteCandidatesByIds,
} from "@/lib/candidate-query";
import {
  ok,
  created,
  fail,
  handleApiError,
  normalizePhone,
} from "@/lib/api-response";

const createCandidateSchema = z.object({
  name: z.string().min(2, "Candidate name is required"),
  phone: z.string().min(10, "Valid phone number is required"),
  alternatePhone: z.string().optional(),
  email: z.string().email().optional().or(z.literal("")),
  city: z.string().optional(),
  state: z.string().optional(),
  source: z.string().optional(),
  productType: z.string().optional(),
  requestedAmount: z.number().min(0).optional(),
  status: z.enum(CANDIDATE_STATUSES).optional(),
  assignedTo: z.string().nullable().optional(),
  notes: z.string().optional(),
  monthKey: z.string().optional(),
});

const SORT_MAP: Record<string, Record<string, 1 | -1>> = {
  newest: { createdAt: -1, _id: -1 },
  oldest: { createdAt: 1, _id: 1 },
  updated: { updatedAt: -1, _id: -1 },
  name: { name: 1, _id: 1 },
};

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const { searchParams } = new URL(req.url);

    const page = Math.max(1, Number(searchParams.get("page") || 1));
    const limit = Math.min(250, Math.max(1, Number(searchParams.get("limit") || 50)));
    const search = (searchParams.get("search") || "").trim();
    const status = searchParams.get("status") || "";
    const assignedTo = searchParams.get("assignedTo") || "";
    const monthKey = searchParams.get("monthKey") || "";
    const dateKey = searchParams.get("dateKey") || "";
    const uploadBatchId = searchParams.get("uploadBatchId") || "";
    const followUpOnly = searchParams.get("followUpOnly") === "true";
    const includeStats = searchParams.get("includeStats") === "true";
    const sortBy = searchParams.get("sortBy") || "updated";

    const filter = buildCandidateFilter(
      {
        search,
        status,
        assignedTo,
        monthKey,
        dateKey,
        uploadBatchId,
        followUpOnly,
      },
      user.role,
      user._id as mongoose.Types.ObjectId
    );

    const sortSpec = SORT_MAP[sortBy] || SORT_MAP.updated;
    const skip = (page - 1) * limit;

    const [
      items,
      total,
      employees,
      totalLeads,
      unassignedCount,
      employeeLeadCounts,
      batches,
    ] = await Promise.all([
      Candidate.find(filter)
        .populate("assignedTo", "name employeeCode email phone")
        .sort(sortSpec)
        .skip(skip)
        .limit(limit)
        .lean(),
      Candidate.countDocuments(filter),
      user.role === "admin"
        ? User.find({ role: "employee" })
            .select("name employeeCode isActive")
            .sort({ name: 1 })
            .lean()
        : Promise.resolve([]),
      includeStats && user.role === "admin"
        ? Candidate.countDocuments({})
        : Promise.resolve(0),
      includeStats && user.role === "admin"
        ? Candidate.countDocuments({ assignedTo: null })
        : Promise.resolve(0),
      includeStats && user.role === "admin"
        ? Candidate.aggregate([
            { $match: { assignedTo: { $ne: null } } },
            { $group: { _id: "$assignedTo", count: { $sum: 1 } } },
          ])
        : Promise.resolve([]),
      includeStats && user.role === "admin"
        ? UploadBatch.find()
            .select("batchName fileName monthKey insertedCount totalRows createdAt")
            .sort({ createdAt: -1 })
            .limit(30)
            .lean()
        : Promise.resolve([]),
    ]);

    const payload: Record<string, unknown> = {
      candidates: items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      employees,
    };

    if (includeStats && user.role === "admin") {
      payload.poolStats = {
        totalLeads,
        unassignedCount,
        assignedCount: Math.max(0, totalLeads - unassignedCount),
      };
      payload.employeeLeadCounts = (
        employeeLeadCounts as Array<{ _id: mongoose.Types.ObjectId; count: number }>
      ).map((e) => ({
        employeeId: String(e._id),
        count: e.count,
      }));
      payload.batches = batches;
    }

    return ok(payload);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const body = createCandidateSchema.parse(await req.json());

    const phone = normalizePhone(body.phone);
    if (phone.length < 10) {
      return fail("Phone number must contain at least 10 digits", 400);
    }

    const duplicate = await Candidate.findOne({ phone });
    if (duplicate) {
      return fail(
        `Duplicate phone number: candidate "${duplicate.name}" already exists`,
        409
      );
    }

    const monthKey = body.monthKey || getLocalDateKey().slice(0, 7);
    let assignedId: mongoose.Types.ObjectId | null = null;
    if (user.role === "admin") {
      if (body.assignedTo && mongoose.Types.ObjectId.isValid(body.assignedTo)) {
        assignedId = new mongoose.Types.ObjectId(body.assignedTo);
      }
    } else {
      assignedId = user._id as mongoose.Types.ObjectId;
    }

    const candidate = await Candidate.create({
      name: body.name.trim(),
      phone,
      alternatePhone: body.alternatePhone
        ? normalizePhone(body.alternatePhone)
        : "",
      email: body.email?.trim() || "",
      city: body.city?.trim() || "",
      state: body.state?.trim() || "",
      source: body.source?.trim() || "Manual Entry",
      productType: body.productType?.trim() || "",
      requestedAmount: body.requestedAmount ?? 0,
      status: body.status || "New",
      assignedTo: assignedId,
      monthKey,
      notes: body.notes?.trim() || "",
      createdBy: user._id,
    });

    if (assignedId) {
      await LeadTransfer.create({
        candidateId: candidate._id,
        fromEmployeeId: null,
        toEmployeeId: assignedId,
        transferredBy: user._id,
        reason: "Initial candidate assignment",
        transferType: "initial_allocation",
        previousStatus: candidate.status,
      });
    }

    const populated = await Candidate.findById(candidate._id)
      .populate("assignedTo", "name employeeCode")
      .lean();

    return created(populated);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    await requireAdmin(req);
    const { ids } = z
      .object({ ids: z.array(z.string()).min(1) })
      .parse(await req.json());
    const validIds = ids
      .filter((id) => mongoose.Types.ObjectId.isValid(id))
      .map((id) => new mongoose.Types.ObjectId(id));
    if (validIds.length === 0) {
      return fail("No valid candidate IDs provided", 400);
    }
    const deletedCount = await cascadeDeleteCandidatesByIds(validIds);
    return ok({ deletedCount });
  } catch (err) {
    return handleApiError(err);
  }
}
