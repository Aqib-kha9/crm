import { NextRequest } from "next/server";
import { z } from "zod";
import mongoose from "mongoose";
import { requireAuth } from "@/lib/auth";
import { CallLog, CALL_STATUSES } from "@/models/CallLog";
import { Candidate, CandidateStatus } from "@/models/Candidate";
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

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const { searchParams } = new URL(req.url);

    const page = Math.max(1, Number(searchParams.get("page") || 1));
    const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit") || 30)));
    const candidateId = searchParams.get("candidateId");
    const employeeId = searchParams.get("employeeId");
    const callStatus = searchParams.get("callStatus");
    const followUpsOnly = searchParams.get("followUpsOnly") === "true";

    const filter: Record<string, unknown> = {};
    if (user.role !== "admin") {
      filter.employeeId = user._id;
    } else if (employeeId && mongoose.Types.ObjectId.isValid(employeeId)) {
      filter.employeeId = new mongoose.Types.ObjectId(employeeId);
    }

    if (candidateId && mongoose.Types.ObjectId.isValid(candidateId)) {
      filter.candidateId = new mongoose.Types.ObjectId(candidateId);
    }
    if (callStatus) {
      filter.callStatus = callStatus;
    }
    if (followUpsOnly) {
      filter.followUpDate = { $ne: null };
      filter.followUpCompleted = false;
    }

    const skip = (page - 1) * limit;
    const [logs, total] = await Promise.all([
      CallLog.find(filter)
        .populate("candidateId", "name phone status city")
        .populate("employeeId", "name employeeCode")
        .populate("recordingId", "audioUrl originalFileName durationSeconds")
        .sort({ callStartedAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      CallLog.countDocuments(filter),
    ]);

    return ok({
      calls: logs,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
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
