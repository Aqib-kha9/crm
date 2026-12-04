import { NextRequest } from "next/server";
import { z } from "zod";
import mongoose from "mongoose";
import { requireAuth } from "@/lib/auth";
import { CallRecording } from "@/models/CallRecording";
import { CallLog } from "@/models/CallLog";
import { Candidate } from "@/models/Candidate";
import { User } from "@/models/User";
import { SystemSettings } from "@/models/SystemSettings";
import { getLocalDateKey } from "@/lib/geo";
import { ok, created, fail, handleApiError } from "@/lib/api-response";

const createRecordingSchema = z.object({
  candidateId: z.string().min(1),
  employeeId: z.string().optional(),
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

const IST_OFFSET_MS = 330 * 60 * 1000;

function istDayStart(dateKey: string): Date {
  return new Date(new Date(`${dateKey}T00:00:00.000Z`).getTime() - IST_OFFSET_MS);
}

function istDayEnd(dateKey: string): Date {
  return new Date(new Date(`${dateKey}T23:59:59.999Z`).getTime() - IST_OFFSET_MS);
}

const SORT_MAP: Record<string, Record<string, 1 | -1>> = {
  newest: { recordedAt: -1, _id: -1 },
  oldest: { recordedAt: 1, _id: 1 },
  longest: { durationSeconds: -1, recordedAt: -1 },
  largest: { fileSizeBytes: -1, recordedAt: -1 },
};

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
    const limit = Math.min(250, Math.max(1, Number(searchParams.get("limit") || 30)));
    const candidateId = searchParams.get("candidateId");
    const employeeId = searchParams.get("employeeId");
    const employeeIdsParam = searchParams.get("employeeIds") || "";
    const search = (searchParams.get("search") || "").trim();
    const datePreset = searchParams.get("datePreset") || "";
    const dateKey = searchParams.get("dateKey") || "";
    const monthKey = searchParams.get("monthKey") || "";
    const fromDate = searchParams.get("fromDate") || "";
    const toDate = searchParams.get("toDate") || "";
    const sortBy = searchParams.get("sortBy") || "newest";
    const includeStats = searchParams.get("includeStats") === "true";

    const filter: Record<string, unknown> = {};
    const baseScope: Record<string, unknown> = {};

    const parsedEmpOids = employeeIdsParam
      .split(",")
      .map((s) => s.trim())
      .filter((s) => mongoose.Types.ObjectId.isValid(s))
      .map((s) => new mongoose.Types.ObjectId(s));

    if (user.role !== "admin") {
      filter.employeeId = user._id;
      baseScope.employeeId = user._id;
    } else if (parsedEmpOids.length > 0) {
      filter.employeeId =
        parsedEmpOids.length === 1 ? parsedEmpOids[0] : { $in: parsedEmpOids };
      baseScope.employeeId = filter.employeeId;
    } else if (employeeId && mongoose.Types.ObjectId.isValid(employeeId)) {
      const empOid = new mongoose.Types.ObjectId(employeeId);
      filter.employeeId = empOid;
      baseScope.employeeId = empOid;
    }

    if (candidateId && mongoose.Types.ObjectId.isValid(candidateId)) {
      filter.candidateId = new mongoose.Types.ObjectId(candidateId);
    }

    // Date filtering on recordedAt (IST)
    const todayKey = getLocalDateKey();
    if (dateKey && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      filter.recordedAt = {
        $gte: istDayStart(dateKey),
        $lte: istDayEnd(dateKey),
      };
    } else if (fromDate || toDate) {
      const range: Record<string, Date> = {};
      if (fromDate && /^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
        range.$gte = istDayStart(fromDate);
      }
      if (toDate && /^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
        range.$lte = istDayEnd(toDate);
      }
      if (Object.keys(range).length > 0) filter.recordedAt = range;
    } else if (monthKey && /^\d{4}-\d{2}$/.test(monthKey)) {
      const [yStr, mStr] = monthKey.split("-");
      const lastDay = new Date(Number(yStr), Number(mStr), 0).getDate();
      filter.recordedAt = {
        $gte: istDayStart(`${monthKey}-01`),
        $lte: istDayEnd(`${monthKey}-${String(lastDay).padStart(2, "0")}`),
      };
    } else if (datePreset === "today") {
      filter.recordedAt = {
        $gte: istDayStart(todayKey),
        $lte: istDayEnd(todayKey),
      };
    } else if (datePreset === "yesterday") {
      const yKey = getLocalDateKey(new Date(Date.now() - 86400000));
      filter.recordedAt = {
        $gte: istDayStart(yKey),
        $lte: istDayEnd(yKey),
      };
    } else if (datePreset === "last7days") {
      const wKey = getLocalDateKey(new Date(Date.now() - 6 * 86400000));
      filter.recordedAt = {
        $gte: istDayStart(wKey),
        $lte: istDayEnd(todayKey),
      };
    } else if (datePreset === "thisMonth") {
      filter.recordedAt = {
        $gte: istDayStart(`${todayKey.slice(0, 7)}-01`),
        $lte: istDayEnd(todayKey),
      };
    }

    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escaped, "i");
      const matchedCands = await Candidate.find({
        $or: [{ name: regex }, { phone: regex }, { city: regex }],
      })
        .select("_id")
        .limit(500)
        .lean();
      const candIds = matchedCands.map((c) => c._id);

      filter.$or = [
        { originalFileName: regex },
        { remarks: regex },
        ...(candIds.length > 0 ? [{ candidateId: { $in: candIds } }] : []),
      ];
    }

    const sortSpec = SORT_MAP[sortBy] || SORT_MAP.newest;
    const skip = (page - 1) * limit;

    const [
      recordings,
      total,
      employees,
      statsAgg,
      todayRecordingsCount,
    ] = await Promise.all([
      CallRecording.find(filter)
        .populate("candidateId", "name phone city status")
        .populate("employeeId", "name employeeCode")
        .sort(sortSpec)
        .skip(skip)
        .limit(limit)
        .lean(),
      CallRecording.countDocuments(filter),
      includeStats && user.role === "admin"
        ? User.find({ role: "employee" })
            .select("name employeeCode isActive")
            .sort({ name: 1 })
            .lean()
        : Promise.resolve([]),
      includeStats
        ? CallRecording.aggregate([
            { $match: filter },
            {
              $group: {
                _id: null,
                totalDurationSeconds: { $sum: "$durationSeconds" },
                totalFileSizeBytes: { $sum: "$fileSizeBytes" },
              },
            },
          ])
        : Promise.resolve([]),
      includeStats
        ? CallRecording.countDocuments({
            ...baseScope,
            recordedAt: {
              $gte: istDayStart(todayKey),
              $lte: istDayEnd(todayKey),
            },
          })
        : Promise.resolve(0),
    ]);

    const responseData: Record<string, unknown> = {
      recordings,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };

    if (includeStats) {
      const aggRow = (statsAgg as Array<{
        totalDurationSeconds?: number;
        totalFileSizeBytes?: number;
      }>)[0];
      responseData.employees = employees;
      responseData.stats = {
        totalRecordings: total,
        totalDurationSeconds: aggRow?.totalDurationSeconds ?? 0,
        totalFileSizeBytes: aggRow?.totalFileSizeBytes ?? 0,
        todayRecordingsCount,
      };
      responseData.allowEmployeeRecordingAccess =
        settings?.allowEmployeeRecordingAccess !== false;
    }

    return ok(responseData);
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

    const ownerId =
      user.role === "admin" &&
      body.employeeId &&
      mongoose.Types.ObjectId.isValid(body.employeeId)
        ? new mongoose.Types.ObjectId(body.employeeId)
        : candidate.assignedTo || user._id;

    const recording = await CallRecording.create({
      candidateId: candidate._id,
      callLogId:
        body.callLogId && mongoose.Types.ObjectId.isValid(body.callLogId)
          ? new mongoose.Types.ObjectId(body.callLogId)
          : null,
      employeeId: ownerId,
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
