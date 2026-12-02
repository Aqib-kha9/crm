import { NextRequest } from "next/server";
import { z } from "zod";
import mongoose from "mongoose";
import { requireAuth } from "@/lib/auth";
import { CallRecording } from "@/models/CallRecording";
import { CallLog } from "@/models/CallLog";
import { Candidate } from "@/models/Candidate";
import { SystemSettings } from "@/models/SystemSettings";
import { ok, created, fail, handleApiError } from "@/lib/api-response";

const createRecordingSchema = z.object({
  candidateId: z.string().min(1),
  callLogId: z.string().nullable().optional(),
  audioUrl: z.string().url("Valid Cloudinary audio URL is required"),
  cloudinaryPublicId: z.string().optional(),
  durationSeconds: z.number().min(0).default(0),
  fileSizeBytes: z.number().min(0).default(0),
  mimeType: z.string().default("audio/mpeg"),
  originalFileName: z.string().default("recording.mp3"),
  recordedAt: z.string().optional(),
  remarks: z.string().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const settings = await SystemSettings.findOne({ key: "default" }).lean();
    if (
      user.role !== "admin" &&
      settings &&
      settings.allowEmployeeRecordingAccess === false
    ) {
      return fail(
        "Recording access is currently restricted to administrators",
        403
      );
    }

    const { searchParams } = new URL(req.url);
    const page = Math.max(1, Number(searchParams.get("page") || 1));
    const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit") || 30)));
    const candidateId = searchParams.get("candidateId");
    const employeeId = searchParams.get("employeeId");

    const filter: Record<string, unknown> = {};
    if (user.role !== "admin") {
      filter.employeeId = user._id;
    } else if (employeeId && mongoose.Types.ObjectId.isValid(employeeId)) {
      filter.employeeId = new mongoose.Types.ObjectId(employeeId);
    }

    if (candidateId && mongoose.Types.ObjectId.isValid(candidateId)) {
      filter.candidateId = new mongoose.Types.ObjectId(candidateId);
    }

    const skip = (page - 1) * limit;
    const [recordings, total] = await Promise.all([
      CallRecording.find(filter)
        .populate("candidateId", "name phone status")
        .populate("employeeId", "name employeeCode")
        .sort({ recordedAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      CallRecording.countDocuments(filter),
    ]);

    return ok({
      recordings,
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
    const body = createRecordingSchema.parse(await req.json());

    if (!mongoose.Types.ObjectId.isValid(body.candidateId)) {
      return fail("Invalid candidateId", 400);
    }
    const candidate = await Candidate.findById(body.candidateId);
    if (!candidate) return fail("Candidate not found", 404);

    if (
      user.role !== "admin" &&
      String(candidate.assignedTo) !== String(user._id)
    ) {
      return fail("Not authorized for this candidate", 403);
    }

    const recording = await CallRecording.create({
      candidateId: candidate._id,
      callLogId:
        body.callLogId && mongoose.Types.ObjectId.isValid(body.callLogId)
          ? new mongoose.Types.ObjectId(body.callLogId)
          : null,
      employeeId: user._id,
      audioUrl: body.audioUrl,
      cloudinaryPublicId: body.cloudinaryPublicId || "",
      durationSeconds: body.durationSeconds,
      fileSizeBytes: body.fileSizeBytes,
      mimeType: body.mimeType,
      originalFileName: body.originalFileName,
      recordedAt: body.recordedAt ? new Date(body.recordedAt) : new Date(),
      remarks: body.remarks?.trim() || "",
    });

    if (recording.callLogId) {
      await CallLog.findByIdAndUpdate(recording.callLogId, {
        $set: { recordingId: recording._id },
      });
    }

    const populated = await CallRecording.findById(recording._id)
      .populate("candidateId", "name phone")
      .populate("employeeId", "name employeeCode")
      .lean();

    return created(populated);
  } catch (err) {
    return handleApiError(err);
  }
}
