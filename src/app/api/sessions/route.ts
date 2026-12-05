import { NextRequest } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { EmployeeSession } from "@/models/EmployeeSession";
import { User } from "@/models/User";
import { ok, fail, handleApiError } from "@/lib/api-response";

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function resolveDateRange(
  datePreset: string | null,
  fromDate: string | null,
  toDate: string | null
) {
  const tzOffsetMs = 330 * 60 * 1000;
  const shifted = new Date(Date.now() + tzOffsetMs);
  const y = shifted.getUTCFullYear();
  const m = shifted.getUTCMonth();
  const d = shifted.getUTCDate();
  const startOfToday = new Date(Date.UTC(y, m, d, 0, 0, 0, 0) - tzOffsetMs);
  const endOfToday = new Date(Date.UTC(y, m, d, 23, 59, 59, 999) - tzOffsetMs);

  if (datePreset === "today") {
    return { $gte: startOfToday, $lte: endOfToday };
  }
  if (datePreset === "yesterday") {
    return {
      $gte: new Date(startOfToday.getTime() - 24 * 60 * 60 * 1000),
      $lte: new Date(endOfToday.getTime() - 24 * 60 * 60 * 1000),
    };
  }
  if (datePreset === "7d") {
    return { $gte: new Date(startOfToday.getTime() - 6 * 24 * 60 * 60 * 1000) };
  }
  if (datePreset === "30d") {
    return { $gte: new Date(startOfToday.getTime() - 29 * 24 * 60 * 60 * 1000) };
  }
  if (datePreset === "month") {
    return { $gte: new Date(Date.UTC(y, m, 1, 0, 0, 0, 0) - tzOffsetMs) };
  }

  if (fromDate || toDate) {
    const range: { $gte?: Date; $lte?: Date } = {};
    if (fromDate) {
      const s = new Date(`${fromDate}T00:00:00.000Z`);
      if (!Number.isNaN(s.getTime())) {
        range.$gte = new Date(s.getTime() - tzOffsetMs);
      }
    }
    if (toDate) {
      const e = new Date(`${toDate}T23:59:59.999Z`);
      if (!Number.isNaN(e.getTime())) {
        range.$lte = new Date(e.getTime() - tzOffsetMs);
      }
    }
    if (range.$gte || range.$lte) return range;
  }

  return null;
}

const bulkActionSchema = z.object({
  action: z.enum(["force_logout_all", "approve_all_pending"]),
  reason: z.string().optional(),
});

export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req);
    const { searchParams } = new URL(req.url);
    const countOnly = searchParams.get("countOnly") === "true";

    if (countOnly) {
      const [pendingCount, activeCount, pendingPreview] = await Promise.all([
        EmployeeSession.countDocuments({ status: "pending" }),
        EmployeeSession.countDocuments({ status: "active" }),
        EmployeeSession.find({ status: "pending" })
          .select("-secretCode")
          .populate(
            "employeeId",
            "name employeeCode email phone department designation shiftStart shiftEnd"
          )
          .sort({ requestedAt: -1 })
          .limit(5)
          .lean(),
      ]);
      return ok({ pendingCount, activeCount, pendingPreview });
    }

    const page = Math.max(1, Number(searchParams.get("page") || 1));
    const exportAll = searchParams.get("exportAll") === "true";
    const limit = exportAll
      ? 5000
      : Math.min(100, Math.max(1, Number(searchParams.get("limit") || 20)));
    const status = searchParams.get("status") || "all";
    const employeeId = searchParams.get("employeeId") || "all";
    const search = (searchParams.get("search") || "").trim();
    const datePreset = searchParams.get("datePreset");
    const fromDate = searchParams.get("fromDate");
    const toDate = searchParams.get("toDate");

    const filter: Record<string, unknown> = {};
    if (status !== "all") {
      filter.status = status;
    }
    if (employeeId !== "all" && mongoose.Types.ObjectId.isValid(employeeId)) {
      filter.employeeId = new mongoose.Types.ObjectId(employeeId);
    }

    const dateRange = resolveDateRange(datePreset, fromDate, toDate);
    if (dateRange) {
      filter.requestedAt = dateRange;
    }

    if (search) {
      const rx = new RegExp(escapeRegex(search), "i");
      const matchedUsers = await User.find({
        $or: [{ name: rx }, { employeeCode: rx }, { email: rx }, { phone: rx }],
      })
        .select("_id")
        .lean();
      const userIds = matchedUsers.map((u) => u._id);

      const orClauses: Record<string, unknown>[] = [
        { deviceInfo: rx },
        { ipAddress: rx },
        { logoutReason: rx },
        { rejectionReason: rx },
      ];
      if (userIds.length > 0) {
        orClauses.push({ employeeId: { $in: userIds } });
      }
      filter.$or = orClauses;
    }

    // Build scope for employeeSummary (same date/emp filters, ignoring status filter so admin sees logins + rejections + force logouts together)
    const summaryMatch: Record<string, unknown> = {};
    if (filter.employeeId) summaryMatch.employeeId = filter.employeeId;
    if (filter.requestedAt) summaryMatch.requestedAt = filter.requestedAt;

    const tzOffsetMs = 330 * 60 * 1000;
    const shifted = new Date(Date.now() + tzOffsetMs);
    const startOfToday = new Date(
      Date.UTC(
        shifted.getUTCFullYear(),
        shifted.getUTCMonth(),
        shifted.getUTCDate(),
        0,
        0,
        0,
        0
      ) - tzOffsetMs
    );

    const [
      pendingRequests,
      activeSessions,
      totalCount,
      sessions,
      todayLoginsCount,
      employeeSummaryRaw,
      employees,
    ] = await Promise.all([
      EmployeeSession.find({ status: "pending" })
        .select("-secretCode")
        .populate(
          "employeeId",
          "name employeeCode email phone department designation shiftStart shiftEnd"
        )
        .sort({ requestedAt: -1 })
        .lean(),
      EmployeeSession.find({ status: "active" })
        .select("-secretCode")
        .populate(
          "employeeId",
          "name employeeCode email phone department designation shiftStart shiftEnd"
        )
        .populate("approvedBy", "name employeeCode")
        .sort({ approvedAt: -1 })
        .lean(),
      EmployeeSession.countDocuments(filter),
      EmployeeSession.find(filter)
        .select("-secretCode")
        .populate(
          "employeeId",
          "name employeeCode email phone department designation shiftStart shiftEnd"
        )
        .populate("approvedBy", "name employeeCode")
        .populate("rejectedBy", "name employeeCode")
        .populate("loggedOutBy", "name employeeCode")
        .sort({ requestedAt: -1 })
        .skip(exportAll ? 0 : (page - 1) * limit)
        .limit(limit)
        .lean(),
      EmployeeSession.countDocuments({
        requestedAt: { $gte: startOfToday },
        status: { $in: ["active", "logged_out", "force_logged_out"] },
      }),
      EmployeeSession.aggregate([
        { $match: summaryMatch },
        {
          $group: {
            _id: "$employeeId",
            totalRequests: { $sum: 1 },
            approvedLogins: {
              $sum: {
                $cond: [
                  { $in: ["$status", ["active", "logged_out", "force_logged_out"]] },
                  1,
                  0,
                ],
              },
            },
            activeNow: {
              $sum: { $cond: [{ $eq: ["$status", "active"] }, 1, 0] },
            },
            rejectedCount: {
              $sum: { $cond: [{ $eq: ["$status", "rejected"] }, 1, 0] },
            },
            forceLogoutCount: {
              $sum: { $cond: [{ $eq: ["$status", "force_logged_out"] }, 1, 0] },
            },
            storedDurationSeconds: { $sum: { $ifNull: ["$durationSeconds", 0] } },
            activeApprovedDates: {
              $push: {
                $cond: [{ $eq: ["$status", "active"] }, "$approvedAt", null],
              },
            },
            firstLoginAt: { $min: "$approvedAt" },
            lastLogoutAt: { $max: "$loggedOutAt" },
            lastRequestedAt: { $max: "$requestedAt" },
          },
        },
        {
          $lookup: {
            from: "users",
            localField: "_id",
            foreignField: "_id",
            as: "emp",
          },
        },
        { $unwind: { path: "$emp", preserveNullAndEmptyArrays: true } },
        {
          $project: {
            employeeId: "$_id",
            name: "$emp.name",
            employeeCode: "$emp.employeeCode",
            phone: "$emp.phone",
            department: "$emp.department",
            designation: "$emp.designation",
            totalRequests: 1,
            approvedLogins: 1,
            activeNow: 1,
            rejectedCount: 1,
            forceLogoutCount: 1,
            storedDurationSeconds: 1,
            activeApprovedDates: 1,
            firstLoginAt: 1,
            lastLogoutAt: 1,
            lastRequestedAt: 1,
          },
        },
        { $sort: { activeNow: -1, lastRequestedAt: -1 } },
      ]),
      User.find({ role: "employee" })
        .select("name employeeCode isActive")
        .sort({ name: 1 })
        .lean(),
    ]);

    const nowMs = Date.now();
    let totalDurationSeconds = 0;
    let totalApprovedLogins = 0;
    let totalForceLoggedOut = 0;
    let totalRejected = 0;

    const employeeSummary = employeeSummaryRaw.map((row) => {
      let liveActiveSec = 0;
      for (const dt of row.activeApprovedDates || []) {
        if (dt) {
          liveActiveSec += Math.max(
            0,
            Math.round((nowMs - new Date(dt).getTime()) / 1000)
          );
        }
      }
      const totalSec = (row.storedDurationSeconds || 0) + liveActiveSec;
      const avgSec =
        row.approvedLogins > 0 ? Math.round(totalSec / row.approvedLogins) : 0;

      totalDurationSeconds += totalSec;
      totalApprovedLogins += row.approvedLogins || 0;
      totalForceLoggedOut += row.forceLogoutCount || 0;
      totalRejected += row.rejectedCount || 0;

      return {
        employeeId: String(row.employeeId),
        name: row.name || "Employee",
        employeeCode: row.employeeCode || "",
        phone: row.phone || "",
        department: row.department || "",
        designation: row.designation || "",
        totalRequests: row.totalRequests,
        approvedLogins: row.approvedLogins,
        activeNow: row.activeNow,
        rejectedCount: row.rejectedCount,
        forceLogoutCount: row.forceLogoutCount,
        totalDurationSeconds: totalSec,
        avgDurationSeconds: avgSec,
        firstLoginAt: row.firstLoginAt,
        lastLogoutAt: row.lastLogoutAt,
        lastRequestedAt: row.lastRequestedAt,
      };
    });

    return ok({
      pendingRequests,
      activeSessions,
      sessions,
      employees,
      employeeSummary,
      totalCount,
      page: exportAll ? 1 : page,
      limit,
      totalPages: Math.max(1, Math.ceil(totalCount / limit)),
      summaryStats: {
        pendingCount: pendingRequests.length,
        activeCount: activeSessions.length,
        todayLoginsCount,
        totalDurationSeconds,
        avgDurationSeconds:
          totalApprovedLogins > 0
            ? Math.round(totalDurationSeconds / totalApprovedLogins)
            : 0,
        forceLoggedOutCount: totalForceLoggedOut,
        rejectedCount: totalRejected,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user: admin } = await requireAdmin(req);
    const body = bulkActionSchema.parse(await req.json());
    const now = new Date();

    if (body.action === "force_logout_all") {
      const activeList = await EmployeeSession.find({
        status: "active",
        employeeId: { $ne: admin._id },
      });

      let count = 0;
      for (const s of activeList) {
        const start = s.approvedAt || s.requestedAt || now;
        s.status = "force_logged_out";
        s.loggedOutAt = now;
        s.loggedOutBy = admin._id;
        s.logoutReason =
          body.reason?.trim() || "Bulk session termination by administrator";
        s.durationSeconds = Math.max(
          0,
          Math.round((now.getTime() - start.getTime()) / 1000)
        );
        await s.save();
        count++;
      }

      return ok({ terminatedCount: count });
    }

    if (body.action === "approve_all_pending") {
      const res = await EmployeeSession.updateMany(
        { status: "pending" },
        {
          $set: {
            status: "active",
            approvedAt: now,
            approvedBy: admin._id,
            lastActiveAt: now,
          },
        }
      );
      return ok({ approvedCount: res.modifiedCount || 0 });
    }

    return fail("Unsupported action");
  } catch (err) {
    return handleApiError(err);
  }
}
