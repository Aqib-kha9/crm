import { NextRequest } from "next/server";
import mongoose from "mongoose";
import { requireAuth } from "@/lib/auth";
import { Attendance } from "@/models/Attendance";
import { SystemSettings } from "@/models/SystemSettings";
import { User } from "@/models/User";
import { getLocalDateKey } from "@/lib/geo";
import { ok, handleApiError } from "@/lib/api-response";

const ATTENDANCE_STATUSES = ["Present", "Late", "Half Day", "Absent"] as const;

const SORT_MAP: Record<string, Record<string, 1 | -1>> = {
  newest: { dateKey: -1, punchInTime: -1, _id: -1 },
  oldest: { dateKey: 1, punchInTime: 1, _id: 1 },
  late: { lateByMinutes: -1, dateKey: -1 },
  hours: { workingMinutes: -1, dateKey: -1 },
};

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const { searchParams } = new URL(req.url);

    const page = Math.max(1, Number(searchParams.get("page") || 1));
    const exportAll =
      searchParams.get("exportAll") === "true" && user.role === "admin";
    const limit = exportAll
      ? 10000
      : Math.min(250, Math.max(1, Number(searchParams.get("limit") || 50)));
    const dateKey = searchParams.get("dateKey") || "";
    const monthKey = searchParams.get("monthKey") || "";
    const datePreset = searchParams.get("datePreset") || "";
    const fromDate = searchParams.get("fromDate") || "";
    const toDate = searchParams.get("toDate") || "";
    const status = searchParams.get("status") || "";
    const employeeId = searchParams.get("employeeId") || "";
    const employeeIdsParam = searchParams.get("employeeIds") || "";
    const search = (searchParams.get("search") || "").trim();
    const sortBy = searchParams.get("sortBy") || "newest";
    const includeStats = searchParams.get("includeStats") === "true";

    const settings = await SystemSettings.findOne({ key: "default" }).lean();
    const tzOffset = settings?.timezoneOffsetMinutes ?? 330;
    const todayKey = getLocalDateKey(new Date(), tzOffset);

    const filter: Record<string, unknown> = {};

    const parsedEmpOids = employeeIdsParam
      .split(",")
      .map((s) => s.trim())
      .filter((s) => mongoose.Types.ObjectId.isValid(s))
      .map((s) => new mongoose.Types.ObjectId(s));

    if (user.role !== "admin") {
      filter.employeeId = user._id;
    } else if (parsedEmpOids.length > 0) {
      filter.employeeId =
        parsedEmpOids.length === 1 ? parsedEmpOids[0] : { $in: parsedEmpOids };
    } else if (employeeId && mongoose.Types.ObjectId.isValid(employeeId)) {
      filter.employeeId = new mongoose.Types.ObjectId(employeeId);
    }

    if (
      status &&
      ATTENDANCE_STATUSES.includes(status as (typeof ATTENDANCE_STATUSES)[number])
    ) {
      filter.status = status;
    }

    // Date-wise filtering on dateKey (YYYY-MM-DD)
    if (dateKey && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      filter.dateKey = dateKey;
    } else if (datePreset === "today") {
      filter.dateKey = todayKey;
    } else if (datePreset === "yesterday") {
      filter.dateKey = getLocalDateKey(
        new Date(Date.now() - 24 * 60 * 60 * 1000),
        tzOffset
      );
    } else if (datePreset === "last7days") {
      const startKey = getLocalDateKey(
        new Date(Date.now() - 6 * 24 * 60 * 60 * 1000),
        tzOffset
      );
      filter.dateKey = { $gte: startKey, $lte: todayKey };
    } else if (datePreset === "thisMonth") {
      filter.dateKey = { $regex: `^${todayKey.slice(0, 7)}` };
    } else if (fromDate || toDate) {
      const range: Record<string, string> = {};
      if (fromDate && /^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
        range.$gte = fromDate;
      }
      if (toDate && /^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
        range.$lte = toDate;
      }
      if (Object.keys(range).length > 0) {
        filter.dateKey = range;
      }
    } else if (monthKey) {
      filter.dateKey = { $regex: `^${monthKey}` };
    }

    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escaped, "i");
      const matchedUsers = await User.find({
        $or: [{ name: regex }, { employeeCode: regex }],
      })
        .select("_id")
        .lean();
      const matchedIds = matchedUsers.map((u) => u._id);

      const searchOr: Array<Record<string, unknown>> = [{ notes: regex }];
      if (matchedIds.length > 0) {
        searchOr.push({ employeeId: { $in: matchedIds } });
      }
      filter.$or = searchOr;
    }

    const sortSpec = SORT_MAP[sortBy] || SORT_MAP.newest;
    const skip = exportAll ? 0 : (page - 1) * limit;

    const [
      records,
      total,
      todayRecord,
      employees,
      statsAgg,
      todayAttendanceDocs,
    ] = await Promise.all([
      Attendance.find(filter)
        .populate("employeeId", "name employeeCode shiftStart shiftEnd isActive")
        .sort(sortSpec)
        .skip(skip)
        .limit(limit)
        .lean(),
      Attendance.countDocuments(filter),
      Attendance.findOne({ employeeId: user._id, dateKey: todayKey }).lean(),
      includeStats && user.role === "admin"
        ? User.find({ role: "employee" })
            .select("name employeeCode shiftStart shiftEnd isActive")
            .sort({ name: 1 })
            .lean()
        : Promise.resolve([]),
      includeStats && user.role === "admin"
        ? Attendance.aggregate([
            { $match: filter },
            {
              $group: {
                _id: null,
                presentCount: {
                  $sum: { $cond: [{ $eq: ["$status", "Present"] }, 1, 0] },
                },
                lateCount: {
                  $sum: { $cond: [{ $eq: ["$status", "Late"] }, 1, 0] },
                },
                halfDayCount: {
                  $sum: { $cond: [{ $eq: ["$status", "Half Day"] }, 1, 0] },
                },
                absentCount: {
                  $sum: { $cond: [{ $eq: ["$status", "Absent"] }, 1, 0] },
                },
                totalWorkingMinutes: { $sum: "$workingMinutes" },
              },
            },
          ])
        : Promise.resolve([]),
      includeStats && user.role === "admin"
        ? Attendance.find({ dateKey: todayKey })
            .select("employeeId status isLate")
            .lean()
        : Promise.resolve([]),
    ]);

    const responseData: Record<string, unknown> = {
      records,
      todayRecord,
      todayKey,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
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
    };

    if (includeStats && user.role === "admin") {
      const aggRow = (statsAgg as Array<{
        presentCount?: number;
        lateCount?: number;
        halfDayCount?: number;
        absentCount?: number;
        totalWorkingMinutes?: number;
      }>)[0];

      const activeEmps = employees.filter((e) => e.isActive);
      const punchedSet = new Set(
        todayAttendanceDocs.map((d) => String(d.employeeId))
      );
      const missingEmployees = activeEmps.filter(
        (e) => !punchedSet.has(String(e._id))
      );

      responseData.employees = employees;
      responseData.stats = {
        totalRecords: total,
        presentCount: aggRow?.presentCount ?? 0,
        lateCount: aggRow?.lateCount ?? 0,
        halfDayCount: aggRow?.halfDayCount ?? 0,
        absentCount: aggRow?.absentCount ?? 0,
        totalWorkingMinutes: aggRow?.totalWorkingMinutes ?? 0,
        avgWorkingMinutes:
          total > 0
            ? Math.round((aggRow?.totalWorkingMinutes ?? 0) / total)
            : 0,
        todaySummary: {
          totalActiveEmployees: activeEmps.length,
          punchedInTodayCount: todayAttendanceDocs.length,
          onTimeTodayCount: todayAttendanceDocs.filter((d) => !d.isLate).length,
          lateTodayCount: todayAttendanceDocs.filter((d) => d.isLate).length,
          missingTodayCount: missingEmployees.length,
          missingEmployees: missingEmployees.map((e) => ({
            _id: String(e._id),
            name: e.name,
            employeeCode: e.employeeCode,
            shiftStart: e.shiftStart,
          })),
        },
      };
    }

    return ok(responseData);
  } catch (err) {
    return handleApiError(err);
  }
}
