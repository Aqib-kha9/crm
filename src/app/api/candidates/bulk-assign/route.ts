import { NextRequest } from "next/server";
import { z } from "zod";
import mongoose from "mongoose";
import { requireAdmin } from "@/lib/auth";
import { Candidate } from "@/models/Candidate";
import { LeadTransfer } from "@/models/LeadTransfer";
import { User } from "@/models/User";
import { buildCandidateFilter } from "@/lib/candidate-query";
import { ok, fail, handleApiError } from "@/lib/api-response";

const filterSchema = z
  .object({
    search: z.string().optional(),
    status: z.string().optional(),
    assignedTo: z.string().optional(),
    monthKey: z.string().optional(),
    dateKey: z.string().optional(),
    uploadBatchId: z.string().optional(),
  })
  .optional();

const bulkAssignSchema = z.object({
  mode: z.enum(["split_equally", "custom_counts", "unassign"]),
  sourcePool: z.enum(["selected", "unassigned", "filter"]).default("unassigned"),
  candidateIds: z.array(z.string()).default([]),
  filter: filterSchema,
  onlyUnassignedInPool: z.boolean().default(false),
  employeeIds: z.array(z.string()).default([]),
  maxLeads: z.number().int().positive().optional(),
  sortOrder: z.enum(["oldest", "newest", "random"]).default("oldest"),
  allocations: z
    .array(
      z.object({
        employeeId: z.string().min(1),
        count: z.number().int().min(0),
      })
    )
    .default([]),
  reason: z.string().optional(),
});

/**
 * High-throughput bulk lead assignment endpoint supporting 10k-60k+ leads:
 * - Split equally across selected active employees (e.g. 10k / 5 = 2k each)
 * - Custom exact count per employee (e.g. Rahul: 2000, Sneha: 3000, ...)
 * - Unassign leads back to the unassigned pool
 */
export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAdmin(req);
    const body = bulkAssignSchema.parse(await req.json());
    const reason =
      (body.reason || "").trim() ||
      (body.mode === "unassign"
        ? "Returned to unassigned pool"
        : "Bulk lead assignment");

    let queryFilter: Record<string, unknown> = {};
    if (body.sourcePool === "selected") {
      const validIds = body.candidateIds
        .filter((id) => mongoose.Types.ObjectId.isValid(id))
        .map((id) => new mongoose.Types.ObjectId(id));
      if (validIds.length === 0) {
        return fail("Please select at least one candidate row", 400);
      }
      queryFilter = { _id: { $in: validIds } };
    } else if (body.sourcePool === "unassigned") {
      queryFilter = buildCandidateFilter(
        {
          ...(body.filter || {}),
          assignedTo: "unassigned",
        },
        "admin",
        user._id as mongoose.Types.ObjectId
      );
    } else {
      queryFilter = buildCandidateFilter(
        body.filter || {},
        "admin",
        user._id as mongoose.Types.ObjectId
      );
      if (body.onlyUnassignedInPool) {
        queryFilter.assignedTo = null;
      }
    }

    // Handle UNASSIGN first
    if (body.mode === "unassign") {
      queryFilter.assignedTo = { $ne: null };
      const docs = await Candidate.find(queryFilter)
        .select("_id assignedTo status")
        .sort({ createdAt: 1, _id: 1 })
        .limit(body.maxLeads ?? 60000)
        .lean();

      if (docs.length === 0) {
        return fail("No assigned leads found matching the selected scope", 400);
      }

      const CHUNK = 2000;
      for (let i = 0; i < docs.length; i += CHUNK) {
        const chunk = docs.slice(i, i + CHUNK);
        const ids = chunk.map((d) => d._id);
        await Candidate.updateMany(
          { _id: { $in: ids } },
          { $set: { assignedTo: null } }
        );
        await LeadTransfer.insertMany(
          chunk.map((d) => ({
            candidateId: d._id,
            fromEmployeeId: d.assignedTo || null,
            toEmployeeId: null,
            transferredBy: user._id,
            reason,
            transferType: "unassign",
            previousStatus: d.status,
            transferredAt: new Date(),
          })),
          { ordered: false }
        );
      }

      return ok({
        mode: "unassign",
        assignedCount: docs.length,
        allocationsApplied: [],
      });
    }

    // Build target bucket counts per employee
    const activeEmployees = await User.find({
      role: "employee",
      isActive: true,
    })
      .select("_id name employeeCode")
      .lean();
    const empMap = new Map(
      activeEmployees.map((e) => [
        String(e._id),
        { _id: e._id as mongoose.Types.ObjectId, name: e.name, employeeCode: e.employeeCode },
      ])
    );

    const requestedBuckets: Array<{
      employee: { _id: mongoose.Types.ObjectId; name: string; employeeCode: string };
      desiredCount: number | null; // null = split equally among all available
    }> = [];

    let fetchLimit = body.maxLeads ?? 60000;

    if (body.mode === "split_equally") {
      const validEmps = body.employeeIds
        .map((id) => empMap.get(id))
        .filter((e): e is NonNullable<typeof e> => Boolean(e));

      if (validEmps.length === 0) {
        return fail("Please select at least one active employee", 400);
      }
      for (const emp of validEmps) {
        requestedBuckets.push({ employee: emp, desiredCount: null });
      }
    } else {
      const nonZero = body.allocations.filter((a) => a.count > 0);
      if (nonZero.length === 0) {
        return fail("Enter at least 1 lead count for an employee", 400);
      }
      let totalRequested = 0;
      for (const alloc of nonZero) {
        const emp = empMap.get(alloc.employeeId);
        if (!emp) {
          return fail("One or more selected employees are inactive or invalid", 400);
        }
        requestedBuckets.push({ employee: emp, desiredCount: alloc.count });
        totalRequested += alloc.count;
      }
      fetchLimit = totalRequested;
    }

    const poolQuery = Candidate.find(queryFilter).select("_id assignedTo status");
    if (body.sortOrder === "newest") {
      poolQuery.sort({ createdAt: -1, _id: -1 });
    } else if (body.sortOrder === "oldest") {
      poolQuery.sort({ createdAt: 1, _id: 1 });
    }
    if (body.sortOrder !== "random") {
      poolQuery.limit(fetchLimit);
    }

    let poolDocs = await poolQuery.lean();
    if (body.sortOrder === "random" && poolDocs.length > 1) {
      for (let i = poolDocs.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = poolDocs[i];
        poolDocs[i] = poolDocs[j];
        poolDocs[j] = tmp;
      }
      if (poolDocs.length > fetchLimit) {
        poolDocs = poolDocs.slice(0, fetchLimit);
      }
    }

    if (poolDocs.length === 0) {
      return fail(
        "No matching leads available in the selected pool to assign",
        400
      );
    }

    // Distribute poolDocs across buckets
    const groupedAssignments = new Map<
      string,
      {
        employee: { _id: mongoose.Types.ObjectId; name: string; employeeCode: string };
        docs: typeof poolDocs;
      }
    >();

    for (const b of requestedBuckets) {
      groupedAssignments.set(String(b.employee._id), {
        employee: b.employee,
        docs: [],
      });
    }

    if (body.mode === "split_equally") {
      const n = requestedBuckets.length;
      for (let i = 0; i < poolDocs.length; i++) {
        const doc = poolDocs[i];
        const target = requestedBuckets[i % n].employee;
        // Skip if already assigned to the exact same employee
        if (String(doc.assignedTo || "") === String(target._id)) continue;
        groupedAssignments.get(String(target._id))!.docs.push(doc);
      }
    } else {
      let cursor = 0;
      for (const b of requestedBuckets) {
        const take = b.desiredCount ?? 0;
        const slice: typeof poolDocs = [];
        while (cursor < poolDocs.length && slice.length < take) {
          const doc = poolDocs[cursor++];
          if (String(doc.assignedTo || "") === String(b.employee._id)) {
            continue;
          }
          slice.push(doc);
        }
        groupedAssignments.get(String(b.employee._id))!.docs.push(...slice);
        if (cursor >= poolDocs.length) break;
      }
    }

    let totalAssigned = 0;
    const allocationsApplied: Array<{
      employeeId: string;
      name: string;
      employeeCode: string;
      count: number;
    }> = [];

    const CHUNK = 2000;
    const now = new Date();

    for (const [empIdStr, group] of groupedAssignments.entries()) {
      if (group.docs.length === 0) continue;

      for (let i = 0; i < group.docs.length; i += CHUNK) {
        const chunk = group.docs.slice(i, i + CHUNK);
        const ids = chunk.map((d) => d._id);

        await Candidate.updateMany(
          { _id: { $in: ids } },
          { $set: { assignedTo: group.employee._id } }
        );

        await LeadTransfer.insertMany(
          chunk.map((d) => ({
            candidateId: d._id,
            fromEmployeeId: d.assignedTo || null,
            toEmployeeId: group.employee._id,
            transferredBy: user._id,
            reason,
            transferType: d.assignedTo ? "bulk" : "initial_allocation",
            previousStatus: d.status,
            transferredAt: now,
          })),
          { ordered: false }
        );
      }

      totalAssigned += group.docs.length;
      allocationsApplied.push({
        employeeId: empIdStr,
        name: group.employee.name,
        employeeCode: group.employee.employeeCode,
        count: group.docs.length,
      });
    }

    if (totalAssigned === 0) {
      return fail(
        "Matching leads are already assigned to those target employees",
        400
      );
    }

    return ok({
      mode: body.mode,
      availableInPool: poolDocs.length,
      assignedCount: totalAssigned,
      allocationsApplied,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
