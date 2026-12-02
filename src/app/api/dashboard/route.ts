import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { Candidate } from "@/models/Candidate";
import { User } from "@/models/User";
import { CallLog } from "@/models/CallLog";
import { FileLogin } from "@/models/FileLogin";
import { Attendance } from "@/models/Attendance";
import { LeadTransfer } from "@/models/LeadTransfer";
import { CallRecording } from "@/models/CallRecording";
import { SystemSettings } from "@/models/SystemSettings";
import { getLocalDateKey } from "@/lib/geo";
import { ok, handleApiError } from "@/lib/api-response";

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const settings = await SystemSettings.findOne({ key: "default" }).lean();
    const tzOffset = settings?.timezoneOffsetMinutes ?? 330;
    const todayKey = getLocalDateKey(new Date(), tzOffset);

    const isAdmin = user.role === "admin";
    const candidateFilter = isAdmin ? {} : { assignedTo: user._id };
    const callFilter = isAdmin ? {} : { employeeId: user._id };
    const fileFilter = isAdmin ? {} : { employeeId: user._id };

    const [
      totalCandidates,
      assignedCandidates,
      unassignedCandidates,
      totalEmployees,
      activeEmployees,
      callStats,
      fileStats,
      totalRecordings,
      totalTransfers,
      todayAttendanceRecords,
      myTodayAttendance,
      upcomingFollowUps,
      statusBreakdown,
      employeePerformance,
      recentTransfers,
    ] = await Promise.all([
      Candidate.countDocuments(candidateFilter),
      Candidate.countDocuments({
        ...candidateFilter,
        assignedTo: { $ne: null },
      }),
      isAdmin ? Candidate.countDocuments({ assignedTo: null }) : Promise.resolve(0),
      isAdmin ? User.countDocuments({ role: "employee" }) : Promise.resolve(1),
      isAdmin
        ? User.countDocuments({ role: "employee", isActive: true })
        : Promise.resolve(1),
      CallLog.aggregate([
        { $match: callFilter },
        {
          $group: {
            _id: null,
            totalCalls: { $sum: 1 },
            received: {
              $sum: { $cond: [{ $eq: ["$callStatus", "Received"] }, 1, 0] },
            },
            notReceived: {
              $sum: {
                $cond: [{ $eq: ["$callStatus", "Not Received"] }, 1, 0],
              },
            },
            interested: {
              $sum: { $cond: [{ $eq: ["$callStatus", "Interested"] }, 1, 0] },
            },
            callBack: {
              $sum: { $cond: [{ $eq: ["$callStatus", "Call Back"] }, 1, 0] },
            },
          },
        },
      ]),
      FileLogin.aggregate([
        { $match: fileFilter },
        {
          $group: {
            _id: null,
            totalFilesLoggedIn: { $sum: 1 },
            totalLoginAmount: { $sum: "$loginAmount" },
            totalDisbursements: {
              $sum: {
                $cond: [{ $eq: ["$disbursementStatus", "Disbursed"] }, 1, 0],
              },
            },
            totalDisbursedAmount: { $sum: "$disbursedAmount" },
          },
        },
      ]),
      CallRecording.countDocuments(callFilter),
      isAdmin ? LeadTransfer.countDocuments() : LeadTransfer.countDocuments({ toEmployeeId: user._id }),
      isAdmin
        ? Attendance.find({ dateKey: todayKey })
            .populate("employeeId", "name employeeCode")
            .lean()
        : Promise.resolve([]),
      Attendance.findOne({ employeeId: user._id, dateKey: todayKey }).lean(),
      Candidate.find({
        ...candidateFilter,
        nextFollowUpAt: { $ne: null },
      })
        .sort({ nextFollowUpAt: 1 })
        .limit(10)
        .populate("assignedTo", "name employeeCode")
        .lean(),
      Candidate.aggregate([
        { $match: candidateFilter },
        { $group: { _id: "$status", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]),
      isAdmin
        ? User.aggregate([
            { $match: { role: "employee" } },
            {
              $lookup: {
                from: "candidates",
                localField: "_id",
                foreignField: "assignedTo",
                as: "leads",
              },
            },
            {
              $lookup: {
                from: "calllogs",
                localField: "_id",
                foreignField: "employeeId",
                as: "calls",
              },
            },
            {
              $lookup: {
                from: "filelogins",
                localField: "_id",
                foreignField: "employeeId",
                as: "files",
              },
            },
            {
              $project: {
                name: 1,
                employeeCode: 1,
                isActive: 1,
                assignedLeads: { $size: "$leads" },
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
                filesLoggedIn: { $size: "$files" },
                disbursements: {
                  $size: {
                    $filter: {
                      input: "$files",
                      as: "f",
                      cond: { $eq: ["$$f.disbursementStatus", "Disbursed"] },
                    },
                  },
                },
              },
            },
            { $sort: { totalCalls: -1 } },
          ])
        : Promise.resolve([]),
      isAdmin
        ? LeadTransfer.find()
            .sort({ transferredAt: -1 })
            .limit(8)
            .populate("candidateId", "name phone")
            .populate("fromEmployeeId", "name")
            .populate("toEmployeeId", "name")
            .lean()
        : Promise.resolve([]),
    ]);

    const cSummary = callStats[0] || {
      totalCalls: 0,
      received: 0,
      notReceived: 0,
      interested: 0,
      callBack: 0,
    };
    const fSummary = fileStats[0] || {
      totalFilesLoggedIn: 0,
      totalLoginAmount: 0,
      totalDisbursements: 0,
      totalDisbursedAmount: 0,
    };

    const presentToday = todayAttendanceRecords.length;
    const lateToday = todayAttendanceRecords.filter((a) => a.isLate).length;

    return ok({
      role: user.role,
      todayKey,
      summary: {
        totalCandidates,
        assignedCandidates,
        unassignedCandidates,
        totalEmployees,
        activeEmployees,
        totalCalls: cSummary.totalCalls,
        callsReceived: cSummary.received,
        callsNotReceived: cSummary.notReceived,
        callsInterested: cSummary.interested,
        callsCallBack: cSummary.callBack,
        totalFilesLoggedIn: fSummary.totalFilesLoggedIn,
        totalLoginAmount: fSummary.totalLoginAmount,
        totalDisbursements: fSummary.totalDisbursements,
        totalDisbursedAmount: fSummary.totalDisbursedAmount,
        totalRecordings,
        totalTransfers,
      },
      attendanceOverview: {
        presentToday,
        lateToday,
        onTimeToday: Math.max(0, presentToday - lateToday),
        absentOrPending: Math.max(0, activeEmployees - presentToday),
        records: todayAttendanceRecords,
        myTodayAttendance,
      },
      statusBreakdown,
      employeePerformance,
      upcomingFollowUps,
      recentTransfers,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
