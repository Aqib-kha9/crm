import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { Attendance } from "@/models/Attendance";
import { SystemSettings } from "@/models/SystemSettings";
import {
  calculateDistanceMeters,
  getLocalDateKey,
  getMinutesSinceMidnight,
  parseTimeHHMM,
} from "@/lib/geo";
import { created, fail, handleApiError } from "@/lib/api-response";

const punchInSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracyMeters: z.number().min(0).optional(),
  isMockLocation: z.boolean().optional(),
  address: z.string().optional(),
  notes: z.string().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const body = punchInSchema.parse(await req.json());

    const settings = await SystemSettings.findOneAndUpdate(
      { key: "default" },
      { $setOnInsert: { key: "default" } },
      { upsert: true, new: true }
    );

    if (settings.blockMockLocation && body.isMockLocation) {
      return fail(
        "Mock / Fake GPS location detected. Disable mock location apps to punch in.",
        403
      );
    }

    const tzOffset = settings.timezoneOffsetMinutes ?? 330;
    const now = new Date();
    const todayKey = getLocalDateKey(now, tzOffset);

    const existing = await Attendance.findOne({
      employeeId: user._id,
      dateKey: todayKey,
    });
    if (existing) {
      return fail("You have already punched in for today", 409);
    }

    const distanceMeters = calculateDistanceMeters(
      body.latitude,
      body.longitude,
      settings.officeLocation.latitude,
      settings.officeLocation.longitude
    );

    const allowedRadius = settings.geofenceRadiusMeters;
    if (settings.strictGeofence && distanceMeters > allowedRadius) {
      return fail(
        `Outside permitted geofence radius! You are ${distanceMeters}m away from ${settings.officeLocation.name} (allowed: ${allowedRadius}m).`,
        403,
        { distanceMeters, allowedRadius }
      );
    }

    const shiftStartStr = user.shiftStart || settings.defaultShiftStart || "09:30";
    const shiftStartMins = parseTimeHHMM(shiftStartStr);
    const currentMins = getMinutesSinceMidnight(now, tzOffset);
    const lateThreshold = settings.lateThresholdMinutes ?? 10;

    const diffMins = currentMins - shiftStartMins;
    const isLate = diffMins > lateThreshold;
    const lateByMinutes = diffMins > 0 ? diffMins : 0;

    const record = await Attendance.create({
      employeeId: user._id,
      dateKey: todayKey,
      punchInTime: now,
      status: isLate ? "Late" : "Present",
      isLate,
      lateByMinutes,
      lateThresholdApplied: lateThreshold,
      geofenceRadiusApplied: allowedRadius,
      punchInLocation: {
        latitude: body.latitude,
        longitude: body.longitude,
        accuracyMeters: body.accuracyMeters ?? 0,
        distanceFromOfficeMeters: distanceMeters,
        isMockLocation: Boolean(body.isMockLocation),
        address: body.address || "",
      },
      notes: body.notes?.trim() || "",
    });

    return created(record);
  } catch (err) {
    return handleApiError(err);
  }
}
