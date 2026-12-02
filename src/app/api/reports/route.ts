import { NextRequest } from "next/server";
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
  const startOfDayUtc = new Date(
    Date.UTC(y, m, d, 0, 0, 0, 0) - tzOffsetMinutes * 60 * 1000
  );
  const endOfDayUtc = new Date(
    Date.UTC(y, m, d, 23, 59, 59, 999) - tzOffsetMinutes * 60 * 1000
  );
  const startOfMonthUtc = new Date(
    Date.UTC(y, m, 1, 0, 0, 0, 0) - tzOffsetMinutes * 60 * 1000
  );
  return { now, startOfDayUtc, endOfDayUtc, startOfMonthUtc };
}

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const { searchParams } = new URL(req.url);

    const period = searchParams.get("period") || "monthly"; // daily | weekly | monthly | custom
    const startParam = searchParams.get("startDate");
    const endParam = searchParams.get("endDate");

    const settings = await SystemSettings.findOne({ key: "default" }).lean();
    const tzOffset = settings?.timezoneOffsetMinutes ?? 330;
    const { startOfDayUtc, endOfDayUtc, startOfMonthUtc } =
      getShiftedDayBounds(tzOffset);

    let startDate: Date;
    let endDate: Date = endOfDayUtc;

    if (startParam) {
      startDate = new Date(`${startParam}T00:00:00.000Z`);
      if (tzOffset !== 0) {
        startDate = new Date(startDate.getTime() - tzOffset * 60 * 1000);
      }
    } else if (period === "daily") {
      startDate = startOfDayUtc;
    } else if (period === "weekly") {
      startDate = new Date(startOfDayUtc.getTime() - 6 * 24 * 60 * 60 * 1000);
    } else {
      startDate = startOfMonthUtc;
    }

    if (endParam) {
      const parsedEnd = new Date(`${endParam}T23:59:59.999Z`);
      endDate =
        tzOffset !== 0
          ? new Date(parsedEnd.getTime() - tzOffset * 60 * 1000)
          : parsedEnd;
    }

    const isAdmin = user.role === "admin";
    const empScope = isAdmin ? {} : { employeeId: user._id };
    const candScope = isAdmin ? {} : { assignedTo: user._id };

    const [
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
    ] = await Promise.all([
      CallLog.aggregate([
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
            totalDurationSeconds: { $sum: "$durationSeconds" },
          },
        },
        { $sort: { count: -1 } },
      ]),
      User.aggregate([
        {
          $match: isAdmin ? { role: "employee" } : { _id: user._id },
        },
        {
          $lookup: {
            from: "calllogs",
            let: { uid: "$_id" },
            pipeline: [
              {
                $match: {
                  $expr: { $eq: ["$employeeId", "$$uid"] },
                  callStartedAt: { $gte: startDate, $lte: endDate },
                },
              },
            ],
            as: "calls",
          },
        },
        {
          $lookup: {
            from: "filelogins",
            let: { uid: "$_id" },
            pipeline: [
              {
                $match: {
                  $expr: { $eq: ["$employeeId", "$$uid"] },
                  loginDate: { $gte: startDate, $lte: endDate },
                },
              },
            ],
            as: "files",
          },
        },
        {
          $project: {
            name: 1,
            employeeCode: 1,
            totalCalls: { $size: "$calls" },
            receivedCalls: {
              $size: {
                $filter: {
                  input: "$calls",
                  as: "c",
                  cond: { $eq: ["$$c.callStatus", "Received"] },
                },
              },
            },
            notReceivedCalls: {
              $size: {
                $filter: {
                  input: "$calls",
                  as: "c",
                  cond: { $eq: ["$$c.callStatus", "Not Received"] },
                },
              },
            },
            interestedCalls: {
              $size: {
                $filter: {
                  input: "$calls",
                  as: "c",
                  cond: { $eq: ["$$c.callStatus", "Interested"] },
                },
              },
            },
            filesLoggedIn: { $size: "$files" },
            disbursedFiles: {
              $size: {
                $filter: {
                  input: "$files",
                  as: "f",
                  cond: { $eq: ["$$f.disbursementStatus", "Disbursed"] },
                },
              },
            },
            disbursedAmount: { $sum: "$files.disbursedAmount" },
          },
        },
      ]),
      Candidate.aggregate([
        { $match: candScope },
        { $group: { _id: "$status", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]),
      LeadTransfer.find({
        ...(isAdmin
          ? {}
          : { $or: [{ fromEmployeeId: user._id }, { toEmployeeId: user._id }] }),
        transferredAt: { $gte: startDate, $lte: endDate },
      })
        .populate("candidateId", "name phone")
        .populate("fromEmployeeId", "name employeeCode")
        .populate("toEmployeeId", "name employeeCode")
        .sort({ transferredAt: -1 })
        .limit(150)
        .lean(),
      SwapShift.find({
        ...(isAdmin
          ? {}
          : { $or: [{ employee1Id: user._id }, { employee2Id: user._id }] }),
        swappedAt: { $gte: startDate, $lte: endDate },
      })
        .populate("employee1Id", "name employeeCode")
        .populate("employee2Id", "name employeeCode")
        .sort({ swappedAt: -1 })
        .limit(100)
        .lean(),
      FileLogin.find({
        ...empScope,
        loginDate: { $gte: startDate, $lte: endDate },
      })
        .populate("candidateId", "name phone")
        .populate("employeeId", "name employeeCode")
        .sort({ loginDate: -1 })
        .limit(150)
        .lean(),
      Attendance.find({
        ...empScope,
        punchInTime: { $gte: startDate, $lte: endDate },
      })
        .populate("employeeId", "name employeeCode")
        .sort({ dateKey: -1 })
        .limit(250)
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
        .limit(150)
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
            notReceived: {
              $sum: { $cond: [{ $eq: ["$callStatus", "Not Received"] }, 1, 0] },
            },
          },
        },
        { $sort: { _id: 1 } },
      ]),
    ]);

    return ok({
      period,
      startDate,
      endDate,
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
