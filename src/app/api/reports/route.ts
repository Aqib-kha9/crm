import { NextRequest } from "next/server";
import mongoose from "mongoose";
import { requireAuth } from "@/lib/auth";
import { Candidate } from "@/models/Candidate";
import { CallLog } from "@/models/CallLog";
import { CallRecording } from "@/models/CallRecording";
import { LeadTransfer } from "@/models/LeadTransfer";
import { SwapShift } from "@/models/SwapShift";
import { FileLogin } from "@/models/FileLogin";
import { Attendance } from "@/models/Attendance";
import { User } from "@/models/User";
import { SystemSettings } from "@/models/SystemSettings";
import { ok, handleApiError } from "@/lib/api-response";

function getShiftedDayBounds(tzOffsetMinutes: number) {
  const now = new Date();
  const shifted = new Date(now.getTime() + tzOffsetMinutes * 60 * 1000);
  const y = shifted.getUTCFullYear();
  const m = shifted.getUTCMonth();
  const d = shifted.getUTCDate();

  const shiftToUtc = (yy: number, mm: number, dd: number, hh: number, mi: number, ss: number, ms: number) =>
    new Date(Date.UTC(yy, mm, dd, hh, mi, ss, ms) - tzOffsetMinutes * 60 * 1000);

  return {
    startOfDayUtc: shiftToUtc(y, m, d, 0, 0, 0, 0),
    endOfDayUtc: shiftToUtc(y, m, d, 23, 59, 59, 999),
    startOfMonthUtc: shiftToUtc(y, m, 1, 0, 0, 0, 0),
    startOfLastMonthUtc: shiftToUtc(y, m - 1, 1, 0, 0, 0, 0),
    endOfLastMonthUtc: shiftToUtc(y, m, 0, 23, 59, 59, 999),
  };
}

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const { searchParams } = new URL(req.url);

    const period = searchParams.get("period") || "monthly";
    const startParam = searchParams.get("startDate");
    const endParam = searchParams.get("endDate");
    const employeeIdsRaw = searchParams.get("employeeIds") || "";

    const settings = await SystemSettings.findOne({ key: "default" }).lean();
    const tzOffset = settings?.timezoneOffsetMinutes ?? 330;
    const bounds = getShiftedDayBounds(tzOffset);

    let startDate: Date = bounds.startOfMonthUtc;
    let endDate: Date = bounds.endOfDayUtc;

    if (period === "custom" && startParam) {
      const s = new Date(`${startParam}T00:00:00.000Z`);
      startDate = tzOffset !== 0 ? new Date(s.getTime() - tzOffset * 60 * 1000) : s;
      if (endParam) {
        const e = new Date(`${endParam}T23:59:59.999Z`);
        endDate = tzOffset !== 0 ? new Date(e.getTime() - tzOffset * 60 * 1000) : e;
      }
    } else if (period === "daily") {
      startDate = bounds.startOfDayUtc;
    } else if (period === "yesterday") {
      startDate = new Date(bounds.startOfDayUtc.getTime() - 24 * 60 * 60 * 1000);
      endDate = new Date(bounds.endOfDayUtc.getTime() - 24 * 60 * 60 * 1000);
    } else if (period === "weekly") {
      startDate = new Date(bounds.startOfDayUtc.getTime() - 6 * 24 * 60 * 60 * 1000);
    } else if (period === "last30") {
      startDate = new Date(bounds.startOfDayUtc.getTime() - 29 * 24 * 60 * 60 * 1000);
    } else if (period === "lastMonth") {
      startDate = bounds.startOfLastMonthUtc;
      endDate = bounds.endOfLastMonthUtc;
    } else {
      startDate = bounds.startOfMonthUtc;
    }

    const isAdmin = user.role === "admin";
    const selectedEmpOids = isAdmin
      ? employeeIdsRaw
          .split(",")
          .map((s) => s.trim())
          .filter((s) => mongoose.Types.ObjectId.isValid(s))
          .map((s) => new mongoose.Types.ObjectId(s))
      : [user._id];

    const hasEmpFilter = !isAdmin || selectedEmpOids.length > 0;
    const empScope = hasEmpFilter
      ? { employeeId: selectedEmpOids.length === 1 ? selectedEmpOids[0] : { $in: selectedEmpOids } }
      : {};
    const candScope = hasEmpFilter
      ? { assignedTo: selectedEmpOids.length === 1 ? selectedEmpOids[0] : { $in: selectedEmpOids } }
      : {};
    const userScope: Record<string, unknown> = !isAdmin
      ? { _id: user._id }
      : selectedEmpOids.length > 0
        ? { _id: { $in: selectedEmpOids } }
        : { role: "employee" as const };

    const [
      employeesList,
      callingByStatus,
      perEmpCalls,
      perEmpFiles,
      perEmpLeads,
      perEmpAttendance,
      candidateStatusReport,
      transferReport,
      transfersCount,
      swapReport,
      swapsCount,
      fileLoginReport,
      attendanceReport,
      recordingsCount,
      recordingsReport,
      dailyTrend,
    ] = await Promise.all([
      User.find(userScope)
        .select("name employeeCode isActive shiftStart shiftEnd department designation")
        .sort({ employeeCode: 1 })
        .lean(),
      CallLog.aggregate<{ _id: string; count: number; totalDurationSeconds: number }>([
        {
          $match: {
            ...empScope,
            callStartedAt: { $gte: startDate, $lte: endDate },
          },
        },
        {
          $group: {
            _id: "$callStatus",
            count: { $sum: 1 },
            totalDurationSeconds: { $sum: { $ifNull: ["$durationSeconds", 0] } },
          },
        },
        { $sort: { count: -1 } },
      ]),
      CallLog.aggregate([
        {
          $match: {
            ...empScope,
            callStartedAt: { $gte: startDate, $lte: endDate },
          },
        },
        {
          $group: {
            _id: "$employeeId",
            totalCalls: { $sum: 1 },
            totalDurationSeconds: { $sum: { $ifNull: ["$durationSeconds", 0] } },
            receivedCalls: {
              $sum: { $cond: [{ $eq: ["$callStatus", "Received"] }, 1, 0] },
            },
            notReceivedCalls: {
              $sum: { $cond: [{ $eq: ["$callStatus", "Not Received"] }, 1, 0] },
            },
            busyCalls: {
              $sum: { $cond: [{ $eq: ["$callStatus", "Busy"] }, 1, 0] },
            },
            switchedOffCalls: {
              $sum: { $cond: [{ $eq: ["$callStatus", "Switched Off"] }, 1, 0] },
            },
            callBackCalls: {
              $sum: { $cond: [{ $eq: ["$callStatus", "Call Back"] }, 1, 0] },
            },
            interestedCalls: {
              $sum: { $cond: [{ $eq: ["$callStatus", "Interested"] }, 1, 0] },
            },
            notInterestedCalls: {
              $sum: { $cond: [{ $eq: ["$callStatus", "Not Interested"] }, 1, 0] },
            },
          },
        },
      ]),
      FileLogin.aggregate([
        {
          $match: {
            ...empScope,
            loginDate: { $gte: startDate, $lte: endDate },
          },
        },
        {
          $group: {
            _id: "$employeeId",
            filesLoggedIn: { $sum: 1 },
            totalLoginAmount: { $sum: { $ifNull: ["$loginAmount", 0] } },
            disbursedFiles: {
              $sum: {
                $cond: [{ $eq: ["$disbursementStatus", "Disbursed"] }, 1, 0],
              },
            },
            disbursedAmount: {
              $sum: {
                $cond: [
                  { $eq: ["$disbursementStatus", "Disbursed"] },
                  { $ifNull: ["$disbursedAmount", 0] },
                  0,
                ],
              },
            },
            pendingDisbursalAmount: {
              $sum: {
                $cond: [
                  { $ne: ["$disbursementStatus", "Disbursed"] },
                  { $ifNull: ["$disbursedAmount", 0] },
                  0,
                ],
              },
            },
          },
        },
      ]),
      Candidate.aggregate([
        { $match: { assignedTo: { $ne: null }, ...candScope } },
        { $group: { _id: "$assignedTo", count: { $sum: 1 } } },
      ]),
      Attendance.aggregate([
        {
          $match: {
            ...empScope,
            punchInTime: { $gte: startDate, $lte: endDate },
          },
        },
        {
          $group: {
            _id: "$employeeId",
            attendanceDays: { $sum: 1 },
            lateDays: { $sum: { $cond: ["$isLate", 1, 0] } },
            workingMinutes: { $sum: { $ifNull: ["$workingMinutes", 0] } },
          },
        },
      ]),
      Candidate.aggregate<{ _id: string; count: number }>([
        { $match: candScope },
        { $group: { _id: "$status", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]),
      LeadTransfer.find({
        ...(hasEmpFilter
          ? {
              $or: [
                { fromEmployeeId: { $in: selectedEmpOids } },
                { toEmployeeId: { $in: selectedEmpOids } },
              ],
            }
          : {}),
        transferredAt: { $gte: startDate, $lte: endDate },
      })
        .populate("candidateId", "name phone")
        .populate("fromEmployeeId", "name employeeCode")
        .populate("toEmployeeId", "name employeeCode")
        .sort({ transferredAt: -1 })
        .limit(400)
        .lean(),
      LeadTransfer.countDocuments({
        ...(hasEmpFilter
          ? {
              $or: [
                { fromEmployeeId: { $in: selectedEmpOids } },
                { toEmployeeId: { $in: selectedEmpOids } },
              ],
            }
          : {}),
        transferredAt: { $gte: startDate, $lte: endDate },
      }),
      SwapShift.find({
        ...(hasEmpFilter
          ? {
              $or: [
                { employee1Id: { $in: selectedEmpOids } },
                { employee2Id: { $in: selectedEmpOids } },
              ],
            }
          : {}),
        swappedAt: { $gte: startDate, $lte: endDate },
      })
        .populate("employee1Id", "name employeeCode")
        .populate("employee2Id", "name employeeCode")
        .sort({ swappedAt: -1 })
        .limit(250)
        .lean(),
      SwapShift.countDocuments({
        ...(hasEmpFilter
          ? {
              $or: [
                { employee1Id: { $in: selectedEmpOids } },
                { employee2Id: { $in: selectedEmpOids } },
              ],
            }
          : {}),
        swappedAt: { $gte: startDate, $lte: endDate },
      }),
      FileLogin.find({
        ...empScope,
        loginDate: { $gte: startDate, $lte: endDate },
      })
        .populate("candidateId", "name phone")
        .populate("employeeId", "name employeeCode")
        .sort({ loginDate: -1 })
        .limit(400)
        .lean(),
      Attendance.find({
        ...empScope,
        punchInTime: { $gte: startDate, $lte: endDate },
      })
        .populate("employeeId", "name employeeCode")
        .sort({ dateKey: -1, punchInTime: -1 })
        .limit(500)
        .lean(),
      CallRecording.countDocuments({
        ...empScope,
        recordedAt: { $gte: startDate, $lte: endDate },
      }),
      CallRecording.find({
        ...empScope,
        recordedAt: { $gte: startDate, $lte: endDate },
      })
        .populate("candidateId", "name phone")
        .populate("employeeId", "name employeeCode")
        .sort({ recordedAt: -1 })
        .limit(300)
        .lean(),
      CallLog.aggregate([
        {
          $match: {
            ...empScope,
            callStartedAt: { $gte: startDate, $lte: endDate },
          },
        },
        {
          $group: {
            _id: {
              $dateToString: {
                format: "%Y-%m-%d",
                date: "$callStartedAt",
                timezone: "+05:30",
              },
            },
            total: { $sum: 1 },
            received: {
              $sum: { $cond: [{ $eq: ["$callStatus", "Received"] }, 1, 0] },
            },
            interested: {
              $sum: { $cond: [{ $eq: ["$callStatus", "Interested"] }, 1, 0] },
            },
            notTaking: {
              $sum: {
                $cond: [
                  { $in: ["$callStatus", ["Not Received", "Busy", "Switched Off"]] },
                  1,
                  0,
                ],
              },
            },
          },
        },
        { $sort: { _id: 1 } },
      ]),
    ]);

    const callMap = new Map(perEmpCalls.map((c) => [String(c._id), c]));
    const fileMap = new Map(perEmpFiles.map((f) => [String(f._id), f]));
    const leadMap = new Map(perEmpLeads.map((l) => [String(l._id), l.count]));
    const attMap = new Map(perEmpAttendance.map((a) => [String(a._id), a]));

    const employeeCallingReport = employeesList.map((u) => {
      const id = String(u._id);
      const c = callMap.get(id);
      const f = fileMap.get(id);
      const a = attMap.get(id);
      return {
        _id: id,
        name: u.name,
        employeeCode: u.employeeCode,
        isActive: u.isActive,
        assignedLeads: leadMap.get(id) ?? 0,
        totalCalls: c?.totalCalls ?? 0,
        totalDurationSeconds: c?.totalDurationSeconds ?? 0,
        receivedCalls: c?.receivedCalls ?? 0,
        notReceivedCalls: c?.notReceivedCalls ?? 0,
        busyCalls: c?.busyCalls ?? 0,
        switchedOffCalls: c?.switchedOffCalls ?? 0,
        callBackCalls: c?.callBackCalls ?? 0,
        interestedCalls: c?.interestedCalls ?? 0,
        notInterestedCalls: c?.notInterestedCalls ?? 0,
        filesLoggedIn: f?.filesLoggedIn ?? 0,
        totalLoginAmount: f?.totalLoginAmount ?? 0,
        disbursedFiles: f?.disbursedFiles ?? 0,
        disbursedAmount: f?.disbursedAmount ?? 0,
        pendingDisbursalAmount: f?.pendingDisbursalAmount ?? 0,
        attendanceDays: a?.attendanceDays ?? 0,
        lateDays: a?.lateDays ?? 0,
        workingMinutes: a?.workingMinutes ?? 0,
      };
    });

    const summary = {
      totalCalls: callingByStatus.reduce((s, r) => s + r.count, 0),
      totalTalkSeconds: callingByStatus.reduce((s, r) => s + r.totalDurationSeconds, 0),
      receivedCalls:
        callingByStatus.find((r) => r._id === "Received")?.count ?? 0,
      interestedCalls:
        callingByStatus.find((r) => r._id === "Interested")?.count ?? 0,
      notTakingCalls: callingByStatus
        .filter((r) => ["Not Received", "Busy", "Switched Off"].includes(r._id))
        .reduce((s, r) => s + r.count, 0),
      totalLeadsInScope: candidateStatusReport.reduce((s, r) => s + r.count, 0),
      filesCount: fileLoginReport.length,
      totalLoginAmount: employeeCallingReport.reduce((s, e) => s + e.totalLoginAmount, 0),
      disbursedCount: employeeCallingReport.reduce((s, e) => s + e.disbursedFiles, 0),
      disbursedAmount: employeeCallingReport.reduce((s, e) => s + e.disbursedAmount, 0),
      pendingDisbursalAmount: employeeCallingReport.reduce(
        (s, e) => s + e.pendingDisbursalAmount,
        0
      ),
      attendanceCount: attendanceReport.length,
      lateCount: attendanceReport.filter((a) => a.isLate).length,
      transfersCount,
      swapsCount,
      recordingsCount,
    };

    return ok({
      period,
      startDate,
      endDate,
      summary,
      callingByStatus,
      employeeCallingReport,
      candidateStatusReport,
      transferReport,
      swapReport,
      fileLoginReport,
      attendanceReport,
      recordingsCount,
      recordingsReport,
      dailyTrend,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
