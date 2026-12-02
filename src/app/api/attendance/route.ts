import { NextRequest } from "next/server";
import mongoose from "mongoose";
import { requireAuth } from "@/lib/auth";
import { Attendance } from "@/models/Attendance";
import { SystemSettings } from "@/models/SystemSettings";
import { getLocalDateKey } from "@/lib/geo";
import { ok, handleApiError } from "@/lib/api-response";

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const { searchParams } = new URL(req.url);
    const dateKey = searchParams.get("dateKey") || "";
    const monthKey = searchParams.get("monthKey") || "";
    const employeeId = searchParams.get("employeeId") || "";

    const settings = await SystemSettings.findOne({ key: "default" }).lean();
    const tzOffset = settings?.timezoneOffsetMinutes ?? 330;
    const todayKey = getLocalDateKey(new Date(), tzOffset);

    const filter: Record<string, unknown> = {};
    if (user.role !== "admin") {
      filter.employeeId = user._id;
    } else if (employeeId && mongoose.Types.ObjectId.isValid(employeeId)) {
      filter.employeeId = new mongoose.Types.ObjectId(employeeId);
    }

    if (dateKey) {
      filter.dateKey = dateKey;
    } else if (monthKey) {
      filter.dateKey = { $regex: `^${monthKey}` };
    }

    const [records, todayRecord] = await Promise.all([
      Attendance.find(filter)
        .populate("employeeId", "name employeeCode shiftStart shiftEnd")
        .sort({ dateKey: -1, punchInTime: -1 })
        .limit(100)
        .lean(),
      Attendance.findOne({ employeeId: user._id, dateKey: todayKey }).lean(),
    ]);

    return ok({
      records,
      todayRecord,
      todayKey,
      geofenceConfig: settings
        ? {
            officeLocation: settings.officeLocation,
            geofenceRadiusMeters: settings.geofenceRadiusMeters,
            strictGeofence: settings.strictGeofence,
            blockMockLocation: settings.blockMockLocation,
            lateThresholdMinutes: settings.lateThresholdMinutes,
            defaultShiftStart: settings.defaultShiftStart,
            defaultShiftEnd: settings.defaultShiftEnd,
          }
        : null,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
