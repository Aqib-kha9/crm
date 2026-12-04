import { NextRequest } from "next/server";
import mongoose from "mongoose";
import { requireAdmin } from "@/lib/auth";
import { LeadTransfer } from "@/models/LeadTransfer";
import { Candidate } from "@/models/Candidate";
import { User } from "@/models/User";
import { ok, created, fail, handleApiError } from "@/lib/api-response";
import { z } from "zod";

const NOT_TAKING_STATUSES = ["Not Received", "Busy", "Switched Off"];
const CHUNK_SIZE = 2000;

const transferSchema = z.object({
  mode: z.enum(["ids", "filter"]).optional().default("ids"),
  candidateIds: z.array(z.string()).optional().default([]),
  fromEmployeeId: z.string().optional(),
  toEmployeeId: z.string().nullable(),
  statuses: z.array(z.string()).optional().default([]),
  callFilter: z
    .enum(["any", "untouched", "attempted_1_plus", "attempted_3_plus"])
    .optional()
    .default("any"),
  search: z.string().optional(),
  countMode: z.enum(["all", "custom"]).optional().default("all"),
  count: z.number().min(0).optional().default(0),
  sortOrder: z
    .enum(["oldest", "newest", "random", "least_calls", "most_calls"])
    .optional()
    .default("oldest"),
  reason: z.string().min(2, "Transfer reason is required"),
  transferType: z
    .enum(["individual", "bulk", "reassignment", "initial_allocation", "unassign"])
    .optional()
    .default("reassignment"),
});

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildSourceFilter(
  sourceId: string,
  params: {
    statuses?: string[];
    callFilter?: string;
    search?: string;
  }
) {
  const filter: Record<string, unknown> =
    sourceId === "unassigned"
      ? { assignedTo: null }
      : { assignedTo: new mongoose.Types.ObjectId(sourceId) };

  if (params.statuses && params.statuses.length > 0) {
    filter.status = { $in: params.statuses };
  }

  if (params.callFilter === "untouched") {
    filter.totalCalls = 0;
  } else if (params.callFilter === "attempted_1_plus") {
    filter.totalCalls = { $gte: 1 };
  } else if (params.callFilter === "attempted_3_plus") {
    filter.totalCalls = { $gte: 3 };
  }

  if (params.search && params.search.trim()) {
    const rx = new RegExp(escapeRegex(params.search.trim()), "i");
    filter.$or = [{ name: rx }, { phone: rx }, { city: rx }];
  }

  return filter;
}

function resolveDateRange(datePreset: string | null) {
  const now = new Date();
  if (datePreset === "today") {
    const s = new Date(now);
    s.setHours(0, 0, 0, 0);
    const e = new Date(now);
    e.setHours(23, 59, 59, 999);
    return { $gte: s, $lte: e };
  }
  if (datePreset === "7d") {
    const s = new Date(now);
    s.setDate(s.getDate() - 6);
    s.setHours(0, 0, 0, 0);
    return { $gte: s };
  }
  if (datePreset === "30d") {
    const s = new Date(now);
    s.setDate(s.getDate() - 29);
    s.setHours(0, 0, 0, 0);
    return { $gte: s };
  }
  if (datePreset === "month") {
    return { $gte: new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0) };
  }
  return null;
}

export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req);
    const { searchParams } = new URL(req.url);
    const mode = searchParams.get("mode");

    if (mode === "breakdown") {
      const sourceId = searchParams.get("sourceEmployeeId") || "unassigned";
      const statuses = (searchParams.get("statuses") || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const callFilter = searchParams.get("callFilter") || "any";
      const search = searchParams.get("search") || "";

      if (
        sourceId !== "unassigned" &&
        !mongoose.Types.ObjectId.isValid(sourceId)
      ) {
        return ok({
          totalSourceLeads: 0,
          notTakingCount: 0,
          matchedCount: 0,
          statusCounts: {},
        });
      }

      const baseMatch =
        sourceId === "unassigned"
          ? { assignedTo: null }
          : { assignedTo: new mongoose.Types.ObjectId(sourceId) };
      const matchedFilter = buildSourceFilter(sourceId, {
        statuses,
        callFilter,
        search,
      });

      const [byStatusRaw, matchedCount] = await Promise.all([
        Candidate.aggregate<{ _id: string; count: number }>([
          { $match: baseMatch },
          { $group: { _id: "$status", count: { $sum: 1 } } },
        ]),
        Candidate.countDocuments(matchedFilter),
      ]);

      const statusCounts: Record<string, number> = {};
      let totalSourceLeads = 0;
      let notTakingCount = 0;
      for (const row of byStatusRaw) {
        statusCounts[row._id] = row.count;
        totalSourceLeads += row.count;
        if (NOT_TAKING_STATUSES.includes(row._id)) {
          notTakingCount += row.count;
        }
      }

      return ok({
        totalSourceLeads,
        notTakingCount,
        matchedCount,
        statusCounts,
      });
    }

    const page = Math.max(1, Number(searchParams.get("page") || 1));
    const exportAll = searchParams.get("exportAll") === "true";
    const limit = exportAll
      ? 5000
      : Math.min(100, Math.max(1, Number(searchParams.get("limit") || 20)));
    const employeeId = searchParams.get("employeeId");
    const transferType = searchParams.get("transferType");
    const datePreset = searchParams.get("datePreset");
    const search = (searchParams.get("search") || "").trim();

    const filter: Record<string, unknown> = {};
    if (
      employeeId &&
      employeeId !== "all" &&
      mongoose.Types.ObjectId.isValid(employeeId)
    ) {
      const oid = new mongoose.Types.ObjectId(employeeId);
      filter.$or = [{ fromEmployeeId: oid }, { toEmployeeId: oid }];
    }
    if (transferType && transferType !== "all") {
      filter.transferType = transferType;
    }
    const dateRange = resolveDateRange(datePreset);
    if (dateRange) {
      filter.transferredAt = dateRange;
    }
    if (search) {
      const rx = new RegExp(escapeRegex(search), "i");
      const [matchedCandidates, matchedUsers] = await Promise.all([
        Candidate.find({ $or: [{ name: rx }, { phone: rx }] })
          .select("_id")
          .limit(200)
          .lean(),
        User.find({ $or: [{ name: rx }, { employeeCode: rx }] })
          .select("_id")
          .lean(),
      ]);
      const cIds = matchedCandidates.map((c) => c._id);
      const uIds = matchedUsers.map((u) => u._id);

      const searchClause = {
        $or: [
          { reason: rx },
          ...(cIds.length > 0 ? [{ candidateId: { $in: cIds } }] : []),
          ...(uIds.length > 0
            ? [{ fromEmployeeId: { $in: uIds } }, { toEmployeeId: { $in: uIds } }]
            : []),
        ],
      };

      if (filter.$or) {
        filter.$and = [{ $or: filter.$or }, searchClause];
        delete filter.$or;
      } else {
        filter.$or = searchClause.$or;
      }
    }

    const [totalCount, transfers, counts, unassignedCount] = await Promise.all([
      LeadTransfer.countDocuments(filter),
      LeadTransfer.find(filter)
        .populate("candidateId", "name phone city status")
        .populate("fromEmployeeId", "name employeeCode")
        .populate("toEmployeeId", "name employeeCode")
        .populate("transferredBy", "name employeeCode")
        .sort({ transferredAt: -1 })
        .skip(exportAll ? 0 : (page - 1) * limit)
        .limit(limit)
        .lean(),
      Candidate.aggregate([
        { $match: { assignedTo: { $ne: null } } },
        { $group: { _id: "$assignedTo", count: { $sum: 1 } } },
      ]),
      Candidate.countDocuments({ assignedTo: null }),
    ]);

    return ok({
      transfers,
      employeeCounts: counts,
      unassignedCount,
      totalCount,
      page: exportAll ? 1 : page,
      limit,
      totalPages: Math.max(1, Math.ceil(totalCount / limit)),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAdmin(req);
    const body = transferSchema.parse(await req.json());

    const isUnassign = !body.toEmployeeId || body.toEmployeeId === "unassigned";
    let targetUser: { _id: mongoose.Types.ObjectId; name: string } | null = null;
    if (!isUnassign) {
      targetUser = await User.findById(body.toEmployeeId).select("_id name");
      if (!targetUser) return fail("Target employee not found", 404);
    }

    let candidates: {
      _id: mongoose.Types.ObjectId;
      assignedTo?: mongoose.Types.ObjectId | null;
      status: string;
    }[] = [];

    if (body.mode === "filter") {
      const sourceId = body.fromEmployeeId || "unassigned";
      if (
        sourceId !== "unassigned" &&
        !mongoose.Types.ObjectId.isValid(sourceId)
      ) {
        return fail("Invalid source employee");
      }
      if (!isUnassign && sourceId === body.toEmployeeId) {
        return fail("Source and destination employee cannot be the same");
      }

      const filter = buildSourceFilter(sourceId, {
        statuses: body.statuses,
        callFilter: body.callFilter,
        search: body.search,
      });

      const limit =
        body.countMode === "custom" ? Math.max(0, Math.floor(body.count || 0)) : 0;

      if (body.countMode === "custom" && limit === 0) {
        return fail("Count must be greater than 0 when using custom count");
      }

      if (body.sortOrder === "random") {
        const pipeline: mongoose.PipelineStage[] = [
          { $match: filter },
          { $sample: { size: limit > 0 ? limit : 50000 } },
          { $project: { _id: 1, assignedTo: 1, status: 1 } },
        ];
        candidates = await Candidate.aggregate(pipeline);
      } else {
        const sortMap: Record<string, Record<string, 1 | -1>> = {
          oldest: { updatedAt: 1, createdAt: 1 },
          newest: { updatedAt: -1, createdAt: -1 },
          least_calls: { totalCalls: 1, updatedAt: 1 },
          most_calls: { totalCalls: -1, updatedAt: -1 },
        };
        let q = Candidate.find(filter)
          .select("_id assignedTo status")
          .sort(sortMap[body.sortOrder] || { updatedAt: 1 });
        if (limit > 0) q = q.limit(limit);
        candidates = await q.lean();
      }
    } else {
      if (body.candidateIds.length === 0) {
        return fail("Select at least one lead to transfer");
      }
      candidates = await Candidate.find({ _id: { $in: body.candidateIds } })
        .select("_id assignedTo status")
        .lean();
    }

    if (candidates.length === 0) {
      return fail("No matching leads found for transfer");
    }

    const ids = candidates.map((c) => c._id);
    const resolvedType = isUnassign
      ? "unassign"
      : body.mode === "filter"
        ? "bulk"
        : body.transferType;

    for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
      await Candidate.updateMany(
        { _id: { $in: ids.slice(i, i + CHUNK_SIZE) } },
        { $set: { assignedTo: targetUser ? targetUser._id : null } }
      );
    }

    const auditLogs = candidates.map((c) => ({
      candidateId: c._id,
      fromEmployeeId: c.assignedTo || null,
      toEmployeeId: targetUser ? targetUser._id : null,
      transferredBy: user._id,
      reason: body.reason,
      transferType: resolvedType,
      previousStatus: c.status,
    }));

    for (let i = 0; i < auditLogs.length; i += CHUNK_SIZE) {
      await LeadTransfer.insertMany(auditLogs.slice(i, i + CHUNK_SIZE), {
        ordered: false,
      });
    }

    return created({
      transferredCount: candidates.length,
      toEmployee: targetUser ? targetUser.name : "Unassigned Pool",
    });
  } catch (err) {
    return handleApiError(err);
  }
}
