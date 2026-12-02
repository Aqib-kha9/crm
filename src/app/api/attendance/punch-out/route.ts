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
import { ok, fail, handleApiError } from "@/lib/api-response";

const punchOutSchema = z.object({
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
    const body = punchOutSchema.parse(await req.json());

    const settings = await SystemSettings.findOneAndUpdate(
      { key: "default" },
      { $setOnInsert: { key: "default" } },
      { upsert: true, new: true }
    );

    if (settings.blockMockLocation && body.isMockLocation) {
      return fail(
        "Mock / Fake GPS location detected. Disable mock location apps to punch out.",
        403
      );
    }

    const tzOffset = settings.timezoneOffsetMinutes ?? 330;
    const now = new Date();
    const todayKey = getLocalDateKey(now, tzOffset);

    const record = await Attendance.findOne({
      employeeId: user._id,
      dateKey: todayKey,
    });
    if (!record) {
      return fail("No punch-in record found for today. Punch in first.", 404);
    }
    if (record.punchOutTime) {
      return fail("You have already punched out for today", 409);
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
        `Outside permitted geofence radius! You are ${distanceMeters}m away from office (allowed: ${allowedRadius}m).`,
        403,
        { distanceMeters, allowedRadius }
      );
    }

    const workingMinutes = Math.max(
      0,
      Math.round((now.getTime() - record.punchInTime.getTime()) / 60000)
    );

    const shiftEndStr = user.shiftEnd || settings.defaultShiftEnd || "18:30";
    const shiftEndMins = parseTimeHHMM(shiftEndStr);
    const currentMins = getMinutesSinceMidnight(now, tzOffset);
    const earlyBy = shiftEndMins - currentMins;

    record.punchOutTime = now;
    record.workingMinutes = workingMinutes;
    record.isEarlyDeparture = earlyBy > 0;
    record.earlyByMinutes = earlyBy > 0 ? earlyBy : 0;
    record.punchOutLocation = {
      latitude: body.latitude,
      longitude: body.longitude,
      accuracyMeters: body.accuracyMeters ?? 0,
      distanceFromOfficeMeters: distanceMeters,
      isMockLocation: Boolean(body.isMockLocation),
      address: body.address || "",
    };
    if (body.notes) {
      record.notes = [record.notes, body.notes.trim()]
        .filter(Boolean)
        .join(" | ");
    }

    await record.save();
    return ok(record);
  } catch (err) {
    return handleApiError(err);
  }
}
