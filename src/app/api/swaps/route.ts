import { NextRequest } from "next/server";
import mongoose from "mongoose";
import { requireAdmin } from "@/lib/auth";
import { SwapShift } from "@/models/SwapShift";
import { Candidate } from "@/models/Candidate";
import { User } from "@/models/User";
import { LeadTransfer } from "@/models/LeadTransfer";
import { ok, created, fail, handleApiError } from "@/lib/api-response";
import { z } from "zod";

const ruleSchema = z.object({
  statuses: z.array(z.string()).optional().default([]),
  callFilter: z
    .enum(["any", "untouched", "attempted_1_plus", "attempted_3_plus"])
    .optional()
    .default("any"),
  search: z.string().optional(),
  city: z.string().optional(),
  monthKey: z.string().optional(),
  countMode: z.enum(["all", "custom"]).optional().default("all"),
  count: z.number().min(0).optional().default(0),
  sortOrder: z
    .enum(["oldest", "newest", "random", "least_calls", "most_calls"])
    .optional()
    .default("oldest"),
});

const swapSchema = z.object({
  employee1Id: z.string().min(1, "Employee 1 is required"),
  employee2Id: z.string().min(1, "Employee 2 is required"),
  exchangeType: z
    .enum(["swap", "one_way_1_to_2", "one_way_2_to_1"])
    .optional()
    .default("swap"),
  emp1CandidateIds: z.array(z.string()).optional().default([]),
  emp2CandidateIds: z.array(z.string()).optional().default([]),
  emp1Count: z.number().min(0).optional(),
  emp2Count: z.number().min(0).optional(),
  emp1Rule: ruleSchema.optional(),
  emp2Rule: ruleSchema.optional(),
  reason: z.string().min(2, "Swap reason is required"),
  notes: z.string().optional(),
});

type RuleInput = z.infer<typeof ruleSchema>;

const NOT_TAKING_STATUSES = ["Not Received", "Busy", "Switched Off"];
const CHUNK_SIZE = 2000;

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildRuleFilter(
  employeeObjectId: mongoose.Types.ObjectId,
  rule?: Partial<RuleInput>
) {
  const filter: Record<string, unknown> = { assignedTo: employeeObjectId };
  if (!rule) return filter;

  if (rule.statuses && rule.statuses.length > 0) {
    filter.status = { $in: rule.statuses };
  }

  if (rule.callFilter === "untouched") {
    filter.totalCalls = 0;
  } else if (rule.callFilter === "attempted_1_plus") {
    filter.totalCalls = { $gte: 1 };
  } else if (rule.callFilter === "attempted_3_plus") {
    filter.totalCalls = { $gte: 3 };
  }

  if (rule.city && rule.city.trim()) {
    filter.city = new RegExp(escapeRegex(rule.city.trim()), "i");
  }

  if (rule.monthKey && rule.monthKey.trim()) {
    filter.monthKey = rule.monthKey.trim();
  }

  if (rule.search && rule.search.trim()) {
    const rx = new RegExp(escapeRegex(rule.search.trim()), "i");
    filter.$or = [{ name: rx }, { phone: rx }, { city: rx }];
  }

  return filter;
}

async function pickCandidatesByRule(
  employeeObjectId: mongoose.Types.ObjectId,
  rule: RuleInput
) {
  const filter = buildRuleFilter(employeeObjectId, rule);
  const limit =
    rule.countMode === "custom" ? Math.max(0, Math.floor(rule.count || 0)) : 0;

  if (rule.countMode === "custom" && limit === 0) {
    return [] as { _id: mongoose.Types.ObjectId; status: string }[];
  }

  if (rule.sortOrder === "random") {
    const pipeline: mongoose.PipelineStage[] = [{ $match: filter }];
    if (limit > 0) {
      pipeline.push({ $sample: { size: limit } });
    } else {
      // Shuffle all matching up to a generous safety ceiling
      pipeline.push({ $sample: { size: 50000 } });
    }
    pipeline.push({ $project: { _id: 1, status: 1 } });
    return Candidate.aggregate(pipeline);
  }

  const sortMap: Record<string, Record<string, 1 | -1>> = {
    oldest: { updatedAt: 1, createdAt: 1 },
    newest: { updatedAt: -1, createdAt: -1 },
    least_calls: { totalCalls: 1, updatedAt: 1 },
    most_calls: { totalCalls: -1, updatedAt: -1 },
  };

  let query = Candidate.find(filter)
    .select("_id status")
    .sort(sortMap[rule.sortOrder] || { updatedAt: 1 });
  if (limit > 0) {
    query = query.limit(limit);
  }
  return query.lean();
}

async function getEmployeeBreakdown(
  empId: string,
  ruleParams: {
    statuses: string[];
    callFilter: RuleInput["callFilter"];
    search?: string;
    city?: string;
    monthKey?: string;
  }
) {
  if (!empId || !mongoose.Types.ObjectId.isValid(empId)) {
    return null;
  }
  const oid = new mongoose.Types.ObjectId(empId);
  const matchedFilter = buildRuleFilter(oid, ruleParams);

  const [byStatusRaw, matchedCount] = await Promise.all([
    Candidate.aggregate<{ _id: string; count: number }>([
      { $match: { assignedTo: oid } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    Candidate.countDocuments(matchedFilter),
  ]);

  const statusCounts: Record<string, number> = {};
  let totalAssigned = 0;
  let notTakingCount = 0;
  for (const row of byStatusRaw) {
    statusCounts[row._id] = row.count;
    totalAssigned += row.count;
    if (NOT_TAKING_STATUSES.includes(row._id)) {
      notTakingCount += row.count;
    }
  }

  return {
    totalAssigned,
    notTakingCount,
    matchedCount,
    statusCounts,
  };
}

function resolveDateRange(
  datePreset: string | null,
  fromDateStr: string | null,
  toDateStr: string | null
) {
  const now = new Date();
  if (datePreset === "today") {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    const end = new Date(now);
    end.setHours(23, 59, 59, 999);
    return { $gte: start, $lte: end };
  }
  if (datePreset === "7d") {
    const start = new Date(now);
    start.setDate(start.getDate() - 6);
    start.setHours(0, 0, 0, 0);
    return { $gte: start };
  }
  if (datePreset === "30d") {
    const start = new Date(now);
    start.setDate(start.getDate() - 29);
    start.setHours(0, 0, 0, 0);
    return { $gte: start };
  }
  if (datePreset === "month") {
    const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    return { $gte: start };
  }

  if (fromDateStr || toDateStr) {
    const range: { $gte?: Date; $lte?: Date } = {};
    if (fromDateStr) {
      const s = new Date(fromDateStr);
      if (!Number.isNaN(s.getTime())) {
        s.setHours(0, 0, 0, 0);
        range.$gte = s;
      }
    }
    if (toDateStr) {
      const e = new Date(toDateStr);
      if (!Number.isNaN(e.getTime())) {
        e.setHours(23, 59, 59, 999);
        range.$lte = e;
      }
    }
    if (range.$gte || range.$lte) return range;
  }

  return null;
}

export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req);
    const { searchParams } = new URL(req.url);
    const mode = searchParams.get("mode");

    if (mode === "breakdown") {
      const emp1Id = searchParams.get("emp1Id") || "";
      const emp2Id = searchParams.get("emp2Id") || "";
      const statusesRaw = searchParams.get("statuses") || "";
      const statuses = statusesRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const callFilterParam = (searchParams.get("callFilter") || "any") as RuleInput["callFilter"];
      const search = searchParams.get("search") || "";
      const city = searchParams.get("city") || "";
      const monthKey = searchParams.get("monthKey") || "";

      const [emp1, emp2] = await Promise.all([
        getEmployeeBreakdown(emp1Id, {
          statuses,
          callFilter: callFilterParam,
          search,
          city,
          monthKey,
        }),
        getEmployeeBreakdown(emp2Id, {
          statuses,
          callFilter: callFilterParam,
          search,
          city,
          monthKey,
        }),
      ]);

      return ok({ emp1, emp2 });
    }

    const page = Math.max(1, Number(searchParams.get("page") || 1));
    const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit") || 15)));
    const status = searchParams.get("status");
    const employeeId = searchParams.get("employeeId");
    const search = (searchParams.get("search") || "").trim();
    const datePreset = searchParams.get("datePreset");
    const fromDate = searchParams.get("fromDate");
    const toDate = searchParams.get("toDate");

    const filter: Record<string, unknown> = {};
    if (status && status !== "all") {
      filter.status = status;
    }
    if (employeeId && employeeId !== "all" && mongoose.Types.ObjectId.isValid(employeeId)) {
      const oid = new mongoose.Types.ObjectId(employeeId);
      filter.$or = [{ employee1Id: oid }, { employee2Id: oid }];
    }

    const dateRange = resolveDateRange(datePreset, fromDate, toDate);
    if (dateRange) {
      filter.swappedAt = dateRange;
    }

    if (search) {
      const rx = new RegExp(escapeRegex(search), "i");
      const matchedUsers = await User.find({
        $or: [{ name: rx }, { employeeCode: rx }],
      })
        .select("_id")
        .lean();
      const matchedUserIds = matchedUsers.map((u) => u._id);

      const searchClause = {
        $or: [
          { reason: rx },
          { notes: rx },
          ...(matchedUserIds.length > 0
            ? [
                { employee1Id: { $in: matchedUserIds } },
                { employee2Id: { $in: matchedUserIds } },
              ]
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

    const [totalCount, swaps, statsAgg] = await Promise.all([
      SwapShift.countDocuments(filter),
      SwapShift.find(filter)
        .populate("employee1Id", "name employeeCode")
        .populate("employee2Id", "name employeeCode")
        .populate("initiatedBy", "name employeeCode")
        .populate("reversedBy", "name employeeCode")
        .sort({ swappedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      SwapShift.aggregate<{
        _id: null;
        totalSwaps: number;
        completedSwaps: number;
        reversedSwaps: number;
        totalLeadsMoved: number;
      }>([
        { $match: filter },
        {
          $group: {
            _id: null,
            totalSwaps: { $sum: 1 },
            completedSwaps: {
              $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] },
            },
            reversedSwaps: {
              $sum: { $cond: [{ $eq: ["$status", "reversed"] }, 1, 0] },
            },
            totalLeadsMoved: {
              $sum: {
                $add: [
                  { $ifNull: ["$emp1ToEmp2Count", 0] },
                  { $ifNull: ["$emp2ToEmp1Count", 0] },
                ],
              },
            },
          },
        },
      ]),
    ]);

    const stats = statsAgg[0] || {
      totalSwaps: 0,
      completedSwaps: 0,
      reversedSwaps: 0,
      totalLeadsMoved: 0,
    };

    return ok({
      swaps,
      totalCount,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(totalCount / limit)),
      stats,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAdmin(req);
    const body = swapSchema.parse(await req.json());

    if (body.employee1Id === body.employee2Id) {
      return fail("Employee 1 and Employee 2 must be different");
    }

    const [emp1, emp2] = await Promise.all([
      User.findById(body.employee1Id).select("_id name employeeCode"),
      User.findById(body.employee2Id).select("_id name employeeCode"),
    ]);

    if (!emp1 || !emp2) {
      return fail("One or both employees not found", 404);
    }

    let emp1Candidates: { _id: mongoose.Types.ObjectId; status: string }[] = [];
    let emp2Candidates: { _id: mongoose.Types.ObjectId; status: string }[] = [];

    const moveEmp1 = body.exchangeType !== "one_way_2_to_1";
    const moveEmp2 = body.exchangeType !== "one_way_1_to_2";

    if (moveEmp1) {
      if (body.emp1CandidateIds.length > 0) {
        emp1Candidates = await Candidate.find({
          _id: { $in: body.emp1CandidateIds },
          assignedTo: emp1._id,
        })
          .select("_id status")
          .lean();
      } else if (body.emp1Rule) {
        emp1Candidates = await pickCandidatesByRule(emp1._id, body.emp1Rule);
      } else if (body.emp1Count && body.emp1Count > 0) {
        emp1Candidates = await Candidate.find({ assignedTo: emp1._id })
          .select("_id status")
          .sort({ updatedAt: -1 })
          .limit(body.emp1Count)
          .lean();
      }
    }

    if (moveEmp2) {
      if (body.emp2CandidateIds.length > 0) {
        emp2Candidates = await Candidate.find({
          _id: { $in: body.emp2CandidateIds },
          assignedTo: emp2._id,
        })
          .select("_id status")
          .lean();
      } else if (body.emp2Rule) {
        emp2Candidates = await pickCandidatesByRule(emp2._id, body.emp2Rule);
      } else if (body.emp2Count && body.emp2Count > 0) {
        emp2Candidates = await Candidate.find({ assignedTo: emp2._id })
          .select("_id status")
          .sort({ updatedAt: -1 })
          .limit(body.emp2Count)
          .lean();
      }
    }

    const emp1Ids = emp1Candidates.map((c) => c._id);
    const emp2Ids = emp2Candidates.map((c) => c._id);

    if (emp1Ids.length === 0 && emp2Ids.length === 0) {
      return fail(
        "No matching leads found to exchange or transfer for the selected criteria"
      );
    }

    // Chunked updates for 60k-scale safety
    for (let i = 0; i < emp1Ids.length; i += CHUNK_SIZE) {
      const chunk = emp1Ids.slice(i, i + CHUNK_SIZE);
      await Candidate.updateMany(
        { _id: { $in: chunk } },
        { $set: { assignedTo: emp2._id } }
      );
    }

    for (let i = 0; i < emp2Ids.length; i += CHUNK_SIZE) {
      const chunk = emp2Ids.slice(i, i + CHUNK_SIZE);
      await Candidate.updateMany(
        { _id: { $in: chunk } },
        { $set: { assignedTo: emp1._id } }
      );
    }

    const modeTag =
      body.exchangeType === "one_way_1_to_2"
        ? `One-Way (${emp1.name} → ${emp2.name})`
        : body.exchangeType === "one_way_2_to_1"
          ? `One-Way (${emp2.name} → ${emp1.name})`
          : `Swap (${emp1.name} ↔ ${emp2.name})`;

    const swap = await SwapShift.create({
      employee1Id: emp1._id,
      employee2Id: emp2._id,
      initiatedBy: user._id,
      emp1ToEmp2CandidateIds: emp1Ids,
      emp2ToEmp1CandidateIds: emp2Ids,
      emp1ToEmp2Count: emp1Ids.length,
      emp2ToEmp1Count: emp2Ids.length,
      reason: body.reason,
      notes: body.notes
        ? `${modeTag} • ${body.notes}`
        : modeTag,
      status: "completed",
    });

    const transferDocs = [
      ...emp1Candidates.map((c) => ({
        candidateId: c._id,
        fromEmployeeId: emp1._id,
        toEmployeeId: emp2._id,
        transferredBy: user._id,
        reason: `${modeTag}: ${body.reason}`,
        transferType: "reassignment" as const,
        previousStatus: c.status,
      })),
      ...emp2Candidates.map((c) => ({
        candidateId: c._id,
        fromEmployeeId: emp2._id,
        toEmployeeId: emp1._id,
        transferredBy: user._id,
        reason: `${modeTag}: ${body.reason}`,
        transferType: "reassignment" as const,
        previousStatus: c.status,
      })),
    ];

    for (let i = 0; i < transferDocs.length; i += CHUNK_SIZE) {
      await LeadTransfer.insertMany(
        transferDocs.slice(i, i + CHUNK_SIZE),
        { ordered: false }
      );
    }

    return created({
      swap,
      movedEmp1ToEmp2: emp1Ids.length,
      movedEmp2ToEmp1: emp2Ids.length,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
