import { NextRequest } from "next/server";
import { z } from "zod";
import mongoose from "mongoose";
import { requireAuth } from "@/lib/auth";
import { CallLog, CALL_STATUSES } from "@/models/CallLog";
import { Candidate, CandidateStatus } from "@/models/Candidate";
import { User } from "@/models/User";
import { getLocalDateKey } from "@/lib/geo";
import { ok, created, fail, handleApiError } from "@/lib/api-response";

const createCallSchema = z.object({
  candidateId: z.string().min(1),
  callStatus: z.enum(CALL_STATUSES),
  productType: z.string().optional(),
  requestedAmount: z.number().min(0).optional(),
  remarks: z.string().optional(),
  callStartedAt: z.string().optional(),
  callEndedAt: z.string().optional(),
  durationSeconds: z.number().min(0).default(0),
  source: z.enum(["manual", "android_call_log", "dialer"]).default("manual"),
  followUpDate: z.string().nullable().optional(),
  followUpNotes: z.string().optional(),
  recordingId: z.string().nullable().optional(),
});

const IST_OFFSET_MS = 330 * 60 * 1000;

function istDayStart(dateKey: string): Date {
  return new Date(new Date(`${dateKey}T00:00:00.000Z`).getTime() - IST_OFFSET_MS);
}

function istDayEnd(dateKey: string): Date {
  return new Date(new Date(`${dateKey}T23:59:59.999Z`).getTime() - IST_OFFSET_MS);
}

const SORT_MAP: Record<string, Record<string, 1 | -1>> = {
  newest: { callStartedAt: -1, _id: -1 },
  oldest: { callStartedAt: 1, _id: 1 },
  duration: { durationSeconds: -1, callStartedAt: -1 },
  followup: { followUpDate: 1, callStartedAt: -1 },
};

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const { searchParams } = new URL(req.url);

    const page = Math.max(1, Number(searchParams.get("page") || 1));
    const limit = Math.min(250, Math.max(1, Number(searchParams.get("limit") || 30)));
    const candidateId = searchParams.get("candidateId");
    const employeeId = searchParams.get("employeeId");
    const employeeIdsParam = searchParams.get("employeeIds") || "";
    const callStatus = searchParams.get("callStatus");
    const followUpsOnly = searchParams.get("followUpsOnly") === "true";
    const followUpDueToday = searchParams.get("followUpDueToday") === "true";
    const search = (searchParams.get("search") || "").trim();
    const datePreset = searchParams.get("datePreset") || "";
    const dateKey = searchParams.get("dateKey") || "";
    const fromDate = searchParams.get("fromDate") || "";
    const toDate = searchParams.get("toDate") || "";
    const sortBy = searchParams.get("sortBy") || "newest";
    const includeStats = searchParams.get("includeStats") === "true";

    const filter: Record<string, unknown> = {};
    const baseScopeFilter: Record<string, unknown> = {};

    const parsedEmpOids = employeeIdsParam
      .split(",")
      .map((s) => s.trim())
      .filter((s) => mongoose.Types.ObjectId.isValid(s))
      .map((s) => new mongoose.Types.ObjectId(s));

    if (user.role !== "admin") {
      filter.employeeId = user._id;
      baseScopeFilter.employeeId = user._id;
    } else if (parsedEmpOids.length > 0) {
      filter.employeeId =
        parsedEmpOids.length === 1 ? parsedEmpOids[0] : { $in: parsedEmpOids };
      baseScopeFilter.employeeId = filter.employeeId;
    } else if (employeeId && mongoose.Types.ObjectId.isValid(employeeId)) {
      const empOid = new mongoose.Types.ObjectId(employeeId);
      filter.employeeId = empOid;
      baseScopeFilter.employeeId = empOid;
    }

    if (candidateId && mongoose.Types.ObjectId.isValid(candidateId)) {
      filter.candidateId = new mongoose.Types.ObjectId(candidateId);
    }
    if (
      callStatus &&
      CALL_STATUSES.includes(callStatus as (typeof CALL_STATUSES)[number])
    ) {
      filter.callStatus = callStatus;
    }
    if (followUpDueToday) {
      const todayStr = getLocalDateKey();
      filter.followUpDate = {
        $gte: istDayStart(todayStr),
        $lte: istDayEnd(todayStr),
      };
      filter.followUpCompleted = false;
    } else if (followUpsOnly) {
      filter.followUpDate = { $ne: null };
      filter.followUpCompleted = false;
    }

    // Date-wise filtering on callStartedAt (IST aligned)
    const todayKey = getLocalDateKey();
    if (dateKey && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      filter.callStartedAt = {
        $gte: istDayStart(dateKey),
        $lte: istDayEnd(dateKey),
      };
    } else if (datePreset === "today") {
      filter.callStartedAt = {
        $gte: istDayStart(todayKey),
        $lte: istDayEnd(todayKey),
      };
    } else if (datePreset === "yesterday") {
      const yKey = getLocalDateKey(new Date(Date.now() - 24 * 60 * 60 * 1000));
      filter.callStartedAt = {
        $gte: istDayStart(yKey),
        $lte: istDayEnd(yKey),
      };
    } else if (datePreset === "last7days") {
      const wKey = getLocalDateKey(new Date(Date.now() - 6 * 24 * 60 * 60 * 1000));
      filter.callStartedAt = {
        $gte: istDayStart(wKey),
        $lte: istDayEnd(todayKey),
      };
    } else if (datePreset === "thisMonth") {
      const mStart = `${todayKey.slice(0, 7)}-01`;
      filter.callStartedAt = {
        $gte: istDayStart(mStart),
        $lte: istDayEnd(todayKey),
      };
    } else if (fromDate || toDate) {
      const range: Record<string, Date> = {};
      if (fromDate && /^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
        range.$gte = istDayStart(fromDate);
      }
      if (toDate && /^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
        range.$lte = istDayEnd(toDate);
      }
      if (Object.keys(range).length > 0) {
        filter.callStartedAt = range;
      }
    }

    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escaped, "i");
      const matchedCandidates = await Candidate.find({
        $or: [{ name: regex }, { phone: regex }, { city: regex }],
      })
        .select("_id")
        .limit(500)
        .lean();
      const matchedCandIds = matchedCandidates.map((c) => c._id);

      filter.$or = [
        { remarks: regex },
        { followUpNotes: regex },
        { productType: regex },
        ...(matchedCandIds.length > 0
          ? [{ candidateId: { $in: matchedCandIds } }]
          : []),
      ];
    }

    const sortSpec = SORT_MAP[sortBy] || SORT_MAP.newest;
    const skip = (page - 1) * limit;

    const [
      logs,
      total,
      employees,
      statsAgg,
      todayCallsCount,
      pendingFollowUpsCount,
    ] = await Promise.all([
      CallLog.find(filter)
        .populate("candidateId", "name phone status city productType requestedAmount")
        .populate("employeeId", "name employeeCode")
        .populate("recordingId", "audioUrl originalFileName durationSeconds")
        .sort(sortSpec)
        .skip(skip)
        .limit(limit)
        .lean(),
      CallLog.countDocuments(filter),
      includeStats && user.role === "admin"
        ? User.find({ role: "employee" })
            .select("name employeeCode isActive")
            .sort({ name: 1 })
            .lean()
        : Promise.resolve([]),
      includeStats
        ? CallLog.aggregate([
            { $match: filter },
            {
              $group: {
                _id: null,
                totalDuration: { $sum: "$durationSeconds" },
                interestedCount: {
                  $sum: {
                    $cond: [{ $eq: ["$callStatus", "Interested"] }, 1, 0],
                  },
                },
                connectedCount: {
                  $sum: {
                    $cond: [
                      {
                        $in: [
                          "$callStatus",
                          ["Received", "Interested", "Call Back"],
                        ],
                      },
                      1,
                      0,
                    ],
                  },
                },
              },
            },
          ])
        : Promise.resolve([]),
      includeStats
        ? CallLog.countDocuments({
            ...baseScopeFilter,
            callStartedAt: {
              $gte: istDayStart(todayKey),
              $lte: istDayEnd(todayKey),
            },
          })
        : Promise.resolve(0),
      includeStats
        ? CallLog.countDocuments({
            ...baseScopeFilter,
            followUpDate: { $ne: null },
            followUpCompleted: false,
          })
        : Promise.resolve(0),
    ]);

    const aggRow = (statsAgg as Array<{
      totalDuration?: number;
      interestedCount?: number;
      connectedCount?: number;
    }>)[0];

    const responseData: Record<string, unknown> = {
      calls: logs,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };

    if (includeStats) {
      responseData.employees = employees;
      responseData.stats = {
        totalMatchingCalls: total,
        totalDurationSeconds: aggRow?.totalDuration ?? 0,
        interestedCount: aggRow?.interestedCount ?? 0,
        connectedCount: aggRow?.connectedCount ?? 0,
        todayCallsCount,
        pendingFollowUpsCount,
      };
    }

    return ok(responseData);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const body = createCallSchema.parse(await req.json());

    if (!mongoose.Types.ObjectId.isValid(body.candidateId)) {
      return fail("Invalid candidateId", 400);
    }

    const candidate = await Candidate.findById(body.candidateId);
    if (!candidate) return fail("Candidate not found", 404);

    if (
      user.role !== "admin" &&
      String(candidate.assignedTo) !== String(user._id)
    ) {
      return fail("You can only log calls for candidates assigned to you", 403);
    }

    const callStartedAt = body.callStartedAt
      ? new Date(body.callStartedAt)
      : new Date();
    const callEndedAt = body.callEndedAt ? new Date(body.callEndedAt) : null;
    const followUpDate = body.followUpDate ? new Date(body.followUpDate) : null;
    const cleanProductType = body.productType?.trim();
    const hasAmountUpdate =
      body.requestedAmount !== undefined &&
      Number.isFinite(body.requestedAmount) &&
      (body.requestedAmount > 0 || (candidate.requestedAmount ?? 0) === 0);

    const callLog = await CallLog.create({
      candidateId: candidate._id,
      employeeId: user._id,
      callStatus: body.callStatus,
      productType: cleanProductType || candidate.productType || "",
      requestedAmount:
        body.requestedAmount !== undefined && body.requestedAmount > 0
          ? body.requestedAmount
          : candidate.requestedAmount || 0,
      remarks: body.remarks?.trim() || "",
      callStartedAt,
      callEndedAt,
      durationSeconds: body.durationSeconds,
      source: body.source,
      followUpDate,
      followUpNotes: body.followUpNotes?.trim() || "",
      followUpCompleted: false,
      recordingId:
        body.recordingId && mongoose.Types.ObjectId.isValid(body.recordingId)
          ? new mongoose.Types.ObjectId(body.recordingId)
          : null,
    });

    // Update Candidate lifecycle state unless already File Logged In / Disbursed
    if (
      candidate.status !== "File Logged In" &&
      candidate.status !== "Disbursed"
    ) {
      candidate.status = body.callStatus as CandidateStatus;
    }
    if (cleanProductType) {
      candidate.productType = cleanProductType;
    }
    if (hasAmountUpdate && body.requestedAmount !== undefined) {
      candidate.requestedAmount = body.requestedAmount;
    }
    candidate.lastCallAt = callStartedAt;
    candidate.lastCallStatus = body.callStatus;
    candidate.totalCalls = (candidate.totalCalls || 0) + 1;
    if (followUpDate) {
      candidate.nextFollowUpAt = followUpDate;
    }
    await candidate.save();

    const populated = await CallLog.findById(callLog._id)
      .populate("candidateId", "name phone status")
      .populate("employeeId", "name employeeCode")
      .populate("recordingId")
      .lean();

    return created(populated);
  } catch (err) {
    return handleApiError(err);
  }
}
