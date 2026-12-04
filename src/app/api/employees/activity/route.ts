import { NextRequest } from "next/server";
import mongoose from "mongoose";
import { requireAdmin } from "@/lib/auth";
import { User } from "@/models/User";
import { Candidate } from "@/models/Candidate";
import { CallLog } from "@/models/CallLog";
import { CallRecording } from "@/models/CallRecording";
import { FileLogin } from "@/models/FileLogin";
import { Attendance } from "@/models/Attendance";
import { LeadTransfer } from "@/models/LeadTransfer";
import { getLocalDateKey } from "@/lib/geo";
import { ok, handleApiError } from "@/lib/api-response";

const IST_OFFSET_MS = 330 * 60 * 1000;

function istDayStart(dateKey: string): Date {
  return new Date(new Date(`${dateKey}T00:00:00.000Z`).getTime() - IST_OFFSET_MS);
}

function istDayEnd(dateKey: string): Date {
  return new Date(new Date(`${dateKey}T23:59:59.999Z`).getTime() - IST_OFFSET_MS);
}

/**
 * Multi-Employee Activity & Meeting Review endpoint.
 * Allows Admin/Client to pick 1, 2, or N employees + date range and view:
 * - Side-by-side employee scorecards (calls, outcomes, talk time, leads, files, disbursements, attendance)
 * - Combined summary KPIs for the selected team
 * - Detailed activity logs (calls, assigned leads, file logins, attendance, recordings)
 */
export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req);
    const { searchParams } = new URL(req.url);

    const employeeIdsParam = searchParams.get("employeeIds") || "";
    const datePreset = searchParams.get("datePreset") || "today"; // today | yesterday | last7days | thisMonth | all
    const exactDate = searchParams.get("dateKey") || "";
    const fromDate = searchParams.get("fromDate") || "";
    const toDate = searchParams.get("toDate") || "";
    const section = searchParams.get("section") || "calls"; // calls | leads | files | attendance | recordings | transfers
    const page = Math.max(1, Number(searchParams.get("page") || 1));
    const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit") || 25)));

    const allEmployees = await User.find({ role: "employee" })
      .select("name email phone employeeCode department designation isActive shiftStart shiftEnd")
      .sort({ name: 1 })
      .lean();

    const requestedIds = employeeIdsParam
      .split(",")
      .map((s) => s.trim())
      .filter((s) => mongoose.Types.ObjectId.isValid(s));

    const targetEmployees =
      requestedIds.length > 0
        ? allEmployees.filter((e) => requestedIds.includes(String(e._id)))
        : allEmployees;

    const targetOids = targetEmployees.map(
      (e) => e._id as mongoose.Types.ObjectId
    );

    // Date bounds (IST)
    const todayKey = getLocalDateKey();
    let startDt: Date | null = null;
    let endDt: Date | null = null;
    let startDateKey = "";
    let endDateKey = "";

    if (exactDate && /^\d{4}-\d{2}-\d{2}$/.test(exactDate)) {
      startDt = istDayStart(exactDate);
      endDt = istDayEnd(exactDate);
      startDateKey = exactDate;
      endDateKey = exactDate;
    } else if (fromDate || toDate) {
      if (fromDate && /^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
        startDt = istDayStart(fromDate);
        startDateKey = fromDate;
      }
      if (toDate && /^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
        endDt = istDayEnd(toDate);
        endDateKey = toDate;
      }
    } else if (datePreset === "today") {
      startDt = istDayStart(todayKey);
      endDt = istDayEnd(todayKey);
      startDateKey = todayKey;
      endDateKey = todayKey;
    } else if (datePreset === "yesterday") {
      const yKey = getLocalDateKey(new Date(Date.now() - 86400000));
      startDt = istDayStart(yKey);
      endDt = istDayEnd(yKey);
      startDateKey = yKey;
      endDateKey = yKey;
    } else if (datePreset === "last7days") {
      const wKey = getLocalDateKey(new Date(Date.now() - 6 * 86400000));
      startDt = istDayStart(wKey);
      endDt = istDayEnd(todayKey);
      startDateKey = wKey;
      endDateKey = todayKey;
    } else if (datePreset === "thisMonth") {
      const mStart = `${todayKey.slice(0, 7)}-01`;
      startDt = istDayStart(mStart);
      endDt = istDayEnd(todayKey);
      startDateKey = mStart;
      endDateKey = todayKey;
    }

    const buildDateRange = () => {
      if (!startDt && !endDt) return undefined;
      const r: Record<string, Date> = {};
      if (startDt) r.$gte = startDt;
      if (endDt) r.$lte = endDt;
      return r;
    };
    const dateRange = buildDateRange();

    const dateKeyRange: Record<string, string> = {};
    if (startDateKey) dateKeyRange.$gte = startDateKey;
    if (endDateKey) dateKeyRange.$lte = endDateKey;

    if (targetOids.length === 0) {
      return ok({
        allEmployees,
        selectedEmployeeIds: [],
        scorecards: [],
        combinedSummary: {
          totalCalls: 0,
          connectedCalls: 0,
          interestedCalls: 0,
          notReceivedCalls: 0,
          callBackCalls: 0,
          totalDurationSeconds: 0,
          pendingFollowUps: 0,
          assignedLeads: 0,
          untouchedLeads: 0,
          filesLoggedIn: 0,
          loginAmount: 0,
          disbursedCount: 0,
          disbursedAmount: 0,
          recordingsCount: 0,
          transfersIn: 0,
          presentDays: 0,
          lateDays: 0,
        },
        activity: { items: [], total: 0, page, limit, totalPages: 1 },
      });
    }

    const empIn = { $in: targetOids };

    const callMatch: Record<string, unknown> = { employeeId: empIn };
    if (dateRange) callMatch.callStartedAt = dateRange;

    const fileMatch: Record<string, unknown> = { employeeId: empIn };
    if (dateRange) fileMatch.loginDate = dateRange;

    const recMatch: Record<string, unknown> = { employeeId: empIn };
    if (dateRange) recMatch.recordedAt = dateRange;

    const transferMatch: Record<string, unknown> = { toEmployeeId: empIn };
    if (dateRange) transferMatch.transferredAt = dateRange;

    const attMatch: Record<string, unknown> = { employeeId: empIn };
    if (Object.keys(dateKeyRange).length > 0) attMatch.dateKey = dateKeyRange;

    // Parallel per-employee aggregations
    const [
      callAgg,
      pendingFollowAgg,
      leadAgg,
      fileAgg,
      recAgg,
      transferAgg,
      attAgg,
    ] = await Promise.all([
      CallLog.aggregate([
        { $match: callMatch },
        {
          $group: {
            _id: "$employeeId",
            totalCalls: { $sum: 1 },
            totalDurationSeconds: { $sum: "$durationSeconds" },
            receivedCalls: {
              $sum: { $cond: [{ $eq: ["$callStatus", "Received"] }, 1, 0] },
            },
            interestedCalls: {
              $sum: { $cond: [{ $eq: ["$callStatus", "Interested"] }, 1, 0] },
            },
            callBackCalls: {
              $sum: { $cond: [{ $eq: ["$callStatus", "Call Back"] }, 1, 0] },
            },
            notReceivedCalls: {
              $sum: {
                $cond: [
                  {
                    $in: [
                      "$callStatus",
                      ["Not Received", "Busy", "Switched Off"],
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            notInterestedCalls: {
              $sum: {
                $cond: [{ $eq: ["$callStatus", "Not Interested"] }, 1, 0],
              },
            },
          },
        },
      ]),
      CallLog.aggregate([
        {
          $match: {
            employeeId: empIn,
            followUpDate: { $ne: null },
            followUpCompleted: false,
          },
        },
        { $group: { _id: "$employeeId", count: { $sum: 1 } } },
      ]),
      Candidate.aggregate([
        { $match: { assignedTo: empIn } },
        {
          $group: {
            _id: "$assignedTo",
            assignedLeads: { $sum: 1 },
            untouchedLeads: {
              $sum: { $cond: [{ $eq: ["$status", "New"] }, 1, 0] },
            },
            interestedLeads: {
              $sum: { $cond: [{ $eq: ["$status", "Interested"] }, 1, 0] },
            },
          },
        },
      ]),
      FileLogin.aggregate([
        { $match: fileMatch },
        {
          $group: {
            _id: "$employeeId",
            filesLoggedIn: { $sum: 1 },
            loginAmount: { $sum: "$loginAmount" },
            disbursedCount: {
              $sum: {
                $cond: [{ $eq: ["$disbursementStatus", "Disbursed"] }, 1, 0],
              },
            },
            disbursedAmount: {
              $sum: {
                $cond: [
                  { $eq: ["$disbursementStatus", "Disbursed"] },
                  "$disbursedAmount",
                  0,
                ],
              },
            },
          },
        },
      ]),
      CallRecording.aggregate([
        { $match: recMatch },
        { $group: { _id: "$employeeId", count: { $sum: 1 } } },
      ]),
      LeadTransfer.aggregate([
        { $match: transferMatch },
        { $group: { _id: "$toEmployeeId", count: { $sum: 1 } } },
      ]),
      Attendance.aggregate([
        { $match: attMatch },
        {
          $group: {
            _id: "$employeeId",
            presentDays: {
              $sum: {
                $cond: [{ $ne: ["$status", "Absent"] }, 1, 0],
              },
            },
            lateDays: {
              $sum: { $cond: ["$isLate", 1, 0] },
            },
            totalLateMinutes: { $sum: "$lateByMinutes" },
            totalWorkingMinutes: { $sum: "$workingMinutes" },
            lastPunchIn: { $max: "$punchInTime" },
          },
        },
      ]),
    ]);

    const toMap = <T extends { _id: mongoose.Types.ObjectId }>(arr: T[]) =>
      new Map(arr.map((item) => [String(item._id), item]));

    const callMap = toMap(callAgg);
    const followMap = toMap(pendingFollowAgg);
    const leadMap = toMap(leadAgg);
    const fileMap = toMap(fileAgg);
    const recMap = toMap(recAgg);
    const trMap = toMap(transferAgg);
    const attMap = toMap(attAgg);

    const combinedSummary = {
      totalCalls: 0,
      connectedCalls: 0,
      interestedCalls: 0,
      notReceivedCalls: 0,
      callBackCalls: 0,
      totalDurationSeconds: 0,
      pendingFollowUps: 0,
      assignedLeads: 0,
      untouchedLeads: 0,
      filesLoggedIn: 0,
      loginAmount: 0,
      disbursedCount: 0,
      disbursedAmount: 0,
      recordingsCount: 0,
      transfersIn: 0,
      presentDays: 0,
      lateDays: 0,
    };

    const scorecards = targetEmployees.map((emp) => {
      const id = String(emp._id);
      const c = callMap.get(id);
      const f = followMap.get(id);
      const l = leadMap.get(id);
      const fl = fileMap.get(id);
      const rc = recMap.get(id);
      const tr = trMap.get(id);
      const at = attMap.get(id);

      const totalCalls = c?.totalCalls ?? 0;
      const connectedCalls =
        (c?.receivedCalls ?? 0) +
        (c?.interestedCalls ?? 0) +
        (c?.callBackCalls ?? 0);

      const card = {
        _id: id,
        name: emp.name,
        employeeCode: emp.employeeCode,
        department: emp.department || "Sales & Calling",
        designation: emp.designation || "Telecaller",
        phone: emp.phone,
        isActive: emp.isActive,
        shiftStart: emp.shiftStart,
        shiftEnd: emp.shiftEnd,
        totalCalls,
        connectedCalls,
        receivedCalls: c?.receivedCalls ?? 0,
        interestedCalls: c?.interestedCalls ?? 0,
        callBackCalls: c?.callBackCalls ?? 0,
        notReceivedCalls: c?.notReceivedCalls ?? 0,
        notInterestedCalls: c?.notInterestedCalls ?? 0,
        totalDurationSeconds: c?.totalDurationSeconds ?? 0,
        pendingFollowUps: f?.count ?? 0,
        assignedLeads: l?.assignedLeads ?? 0,
        untouchedLeads: l?.untouchedLeads ?? 0,
        interestedLeads: l?.interestedLeads ?? 0,
        filesLoggedIn: fl?.filesLoggedIn ?? 0,
        loginAmount: fl?.loginAmount ?? 0,
        disbursedCount: fl?.disbursedCount ?? 0,
        disbursedAmount: fl?.disbursedAmount ?? 0,
        recordingsCount: rc?.count ?? 0,
        transfersIn: tr?.count ?? 0,
        presentDays: at?.presentDays ?? 0,
        lateDays: at?.lateDays ?? 0,
        totalLateMinutes: at?.totalLateMinutes ?? 0,
        totalWorkingMinutes: at?.totalWorkingMinutes ?? 0,
        lastPunchIn: at?.lastPunchIn ?? null,
      };

      combinedSummary.totalCalls += card.totalCalls;
      combinedSummary.connectedCalls += card.connectedCalls;
      combinedSummary.interestedCalls += card.interestedCalls;
      combinedSummary.notReceivedCalls += card.notReceivedCalls;
      combinedSummary.callBackCalls += card.callBackCalls;
      combinedSummary.totalDurationSeconds += card.totalDurationSeconds;
      combinedSummary.pendingFollowUps += card.pendingFollowUps;
      combinedSummary.assignedLeads += card.assignedLeads;
      combinedSummary.untouchedLeads += card.untouchedLeads;
      combinedSummary.filesLoggedIn += card.filesLoggedIn;
      combinedSummary.loginAmount += card.loginAmount;
      combinedSummary.disbursedCount += card.disbursedCount;
      combinedSummary.disbursedAmount += card.disbursedAmount;
      combinedSummary.recordingsCount += card.recordingsCount;
      combinedSummary.transfersIn += card.transfersIn;
      combinedSummary.presentDays += card.presentDays;
      combinedSummary.lateDays += card.lateDays;

      return card;
    });

    // Paginated detail feed for the active drilldown tab
    const skip = (page - 1) * limit;
    let items: unknown[] = [];
    let activityTotal = 0;

    if (section === "leads") {
      [items, activityTotal] = await Promise.all([
        Candidate.find({ assignedTo: empIn })
          .populate("assignedTo", "name employeeCode")
          .sort({ updatedAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        Candidate.countDocuments({ assignedTo: empIn }),
      ]);
    } else if (section === "files") {
      [items, activityTotal] = await Promise.all([
        FileLogin.find(fileMatch)
          .populate("candidateId", "name phone city")
          .populate("employeeId", "name employeeCode")
          .sort({ loginDate: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        FileLogin.countDocuments(fileMatch),
      ]);
    } else if (section === "attendance") {
      [items, activityTotal] = await Promise.all([
        Attendance.find(attMatch)
          .populate("employeeId", "name employeeCode")
          .sort({ punchInTime: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        Attendance.countDocuments(attMatch),
      ]);
    } else if (section === "recordings") {
      [items, activityTotal] = await Promise.all([
        CallRecording.find(recMatch)
          .populate("candidateId", "name phone")
          .populate("employeeId", "name employeeCode")
          .sort({ recordedAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        CallRecording.countDocuments(recMatch),
      ]);
    } else if (section === "transfers") {
      const trOrMatch: Record<string, unknown> = {
        $or: [{ toEmployeeId: empIn }, { fromEmployeeId: empIn }],
      };
      if (dateRange) trOrMatch.transferredAt = dateRange;
      [items, activityTotal] = await Promise.all([
        LeadTransfer.find(trOrMatch)
          .populate("candidateId", "name phone status")
          .populate("fromEmployeeId", "name employeeCode")
          .populate("toEmployeeId", "name employeeCode")
          .sort({ transferredAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        LeadTransfer.countDocuments(trOrMatch),
      ]);
    } else {
      // Default: calls
      [items, activityTotal] = await Promise.all([
        CallLog.find(callMatch)
          .populate("candidateId", "name phone city status productType requestedAmount")
          .populate("employeeId", "name employeeCode")
          .sort({ callStartedAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        CallLog.countDocuments(callMatch),
      ]);
    }

    return ok({
      allEmployees,
      selectedEmployeeIds: targetOids.map((id) => String(id)),
      scorecards,
      combinedSummary,
      activity: {
        section,
        items,
        page,
        limit,
        total: activityTotal,
        totalPages: Math.max(1, Math.ceil(activityTotal / limit)),
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
