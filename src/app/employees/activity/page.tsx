"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import {
  PhoneCall,
  Users,
  BadgeIndianRupee,
  MapPinCheck,
  Download,
  Check,
  Calendar,
  Timer,
  Mic,
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Focus,
  ArrowLeft,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { AvatarInitials, EmptyState, SurfaceCard } from "@/components/UiPrimitives";
import {
  api,
  exportToCsv,
  formatCurrencyINR,
  formatDateTime,
} from "@/lib/client-api";

interface EmployeeOption {
  _id: string;
  name: string;
  employeeCode: string;
  department?: string;
  designation?: string;
  isActive: boolean;
  shiftStart?: string;
  shiftEnd?: string;
}

interface Scorecard {
  _id: string;
  name: string;
  employeeCode: string;
  department: string;
  designation: string;
  phone: string;
  isActive: boolean;
  shiftStart: string;
  shiftEnd: string;
  totalCalls: number;
  connectedCalls: number;
  receivedCalls: number;
  interestedCalls: number;
  callBackCalls: number;
  notReceivedCalls: number;
  notInterestedCalls: number;
  totalDurationSeconds: number;
  pendingFollowUps: number;
  assignedLeads: number;
  untouchedLeads: number;
  interestedLeads: number;
  filesLoggedIn: number;
  loginAmount: number;
  disbursedCount: number;
  disbursedAmount: number;
  recordingsCount: number;
  transfersIn: number;
  presentDays: number;
  lateDays: number;
  totalLateMinutes: number;
  totalWorkingMinutes: number;
  lastPunchIn?: string | null;
}

interface ActivityResponse {
  allEmployees: EmployeeOption[];
  selectedEmployeeIds: string[];
  scorecards: Scorecard[];
  combinedSummary: {
    totalCalls: number;
    connectedCalls: number;
    interestedCalls: number;
    notReceivedCalls: number;
    callBackCalls: number;
    totalDurationSeconds: number;
    pendingFollowUps: number;
    assignedLeads: number;
    untouchedLeads: number;
    filesLoggedIn: number;
    loginAmount: number;
    disbursedCount: number;
    disbursedAmount: number;
    recordingsCount: number;
    transfersIn: number;
    presentDays: number;
    lateDays: number;
  };
  activity: {
    section: string;
    items: Array<Record<string, unknown>>;
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${rem}s`;
  return `${rem}s`;
}

export default function EmployeeActivityPage() {
  const [data, setData] = useState<ActivityResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const [selectedEmpIds, setSelectedEmpIds] = useState<string[]>([]);
  const [initializedUrl, setInitializedUrl] = useState(false);

  const [datePreset, setDatePreset] = useState<
    "today" | "yesterday" | "last7days" | "thisMonth" | "all"
  >("today");
  const [exactDate, setExactDate] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const [section, setSection] = useState<
    "calls" | "leads" | "files" | "attendance" | "recordings" | "transfers"
  >("calls");
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const emps = sp.get("employees");
      if (emps) {
        const list = emps
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        if (list.length > 0) setSelectedEmpIds(list);
      }
      const preset = sp.get("datePreset");
      if (
        preset &&
        ["today", "yesterday", "last7days", "thisMonth", "all"].includes(preset)
      ) {
        setDatePreset(preset as typeof datePreset);
      }
    }
    setInitializedUrl(true);
  }, []);

  const loadActivity = useCallback(async () => {
    if (!initializedUrl) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        datePreset,
        section,
        page: String(page),
        limit: "25",
      });
      if (selectedEmpIds.length > 0) {
        qs.set("employeeIds", selectedEmpIds.join(","));
      }
      if (exactDate) qs.set("dateKey", exactDate);
      if (fromDate) qs.set("fromDate", fromDate);
      if (toDate) qs.set("toDate", toDate);

      const res = await api.get<ActivityResponse>(
        `/api/employees/activity?${qs.toString()}`
      );
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [
    initializedUrl,
    selectedEmpIds,
    datePreset,
    exactDate,
    fromDate,
    toDate,
    section,
    page,
  ]);

  useEffect(() => {
    loadActivity();
  }, [loadActivity]);

  const toggleEmployee = (id: string) => {
    setPage(1);
    setSelectedEmpIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const exportMeetingCsv = () => {
    if (!data?.scorecards.length) return;
    exportToCsv(
      `meeting-review-${datePreset}.csv`,
      data.scorecards.map((s) => ({
        Employee: s.name,
        Code: s.employeeCode,
        TotalCalls: s.totalCalls,
        ConnectedCalls: s.connectedCalls,
        InterestedCalls: s.interestedCalls,
        CallBackCalls: s.callBackCalls,
        NotReceivedBusySwitchedOff: s.notReceivedCalls,
        TalkTime: formatDuration(s.totalDurationSeconds),
        AssignedLeads: s.assignedLeads,
        UntouchedLeads: s.untouchedLeads,
        PendingFollowUps: s.pendingFollowUps,
        FilesLoggedIn: s.filesLoggedIn,
        LoginAmountINR: s.loginAmount,
        DisbursedFiles: s.disbursedCount,
        DisbursedAmountINR: s.disbursedAmount,
        RecordingsUploaded: s.recordingsCount,
        PresentDays: s.presentDays,
        LateDays: s.lateDays,
      }))
    );
  };

  const summary = data?.combinedSummary;
  const allEmployees = data?.allEmployees || [];
  const scorecards = data?.scorecards || [];
  const activity = data?.activity;

  return (
    <AppShell
      title="Employee Activity & Meeting Review"
      subtitle="Select 1, 2, or any custom team members to review complete calls, leads, disbursements & attendance"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/employees"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold shadow-2xs transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Employees
          </Link>
          <button
            type="button"
            onClick={exportMeetingCsv}
            disabled={!scorecards.length}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#4C5CE5] hover:bg-[#3e4ed6] text-white text-xs font-semibold shadow-sm cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            Export Meeting Report
          </button>
        </div>
      }
    >
      {/* Meeting Setup Card: Pick Employees + Date Range */}
      <SurfaceCard className="p-5 mb-5 space-y-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              1. Who Are You Meeting With? (Pick 1, 2, or Any Employees)
            </span>
            <span className="text-xs font-semibold text-[#4C5CE5]">
              {selectedEmpIds.length === 0
                ? `Showing All ${allEmployees.length} Employees`
                : `${selectedEmpIds.length} Employee${selectedEmpIds.length > 1 ? "s" : ""} Selected`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSelectedEmpIds([]);
                setPage(1);
              }}
              className={`px-3.5 py-2 rounded-full text-xs font-bold transition cursor-pointer ${
                selectedEmpIds.length === 0
                  ? "bg-[#4C5CE5] text-white shadow-xs"
                  : "bg-slate-100 text-slate-700 hover:bg-[#EEF2FF]"
              }`}
            >
              All Employees ({allEmployees.length})
            </button>

            {allEmployees.map((emp) => {
              const selected = selectedEmpIds.includes(emp._id);
              return (
                <button
                  key={emp._id}
                  type="button"
                  onClick={() => toggleEmployee(emp._id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold transition cursor-pointer ${
                    selected
                      ? "bg-[#4C5CE5] text-white shadow-xs"
                      : "bg-[#F4F7FD] text-slate-700 hover:bg-[#E8ECFD]"
                  }`}
                >
                  {selected && <Check className="w-3.5 h-3.5" />}
                  <span>{emp.name}</span>
                  <span
                    className={`text-[10px] ${
                      selected ? "text-indigo-100" : "text-slate-400"
                    }`}
                  >
                    {emp.employeeCode}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 mr-1">
              2. Period:
            </span>
            {[
              { key: "today", label: "Today" },
              { key: "yesterday", label: "Yesterday" },
              { key: "last7days", label: "Last 7 Days" },
              { key: "thisMonth", label: "This Month" },
              { key: "all", label: "All Time" },
            ].map((p) => {
              const active = !exactDate && !fromDate && !toDate && datePreset === p.key;
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => {
                    setExactDate("");
                    setFromDate("");
                    setToDate("");
                    setDatePreset(p.key as typeof datePreset);
                    setPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition ${
                    active
                      ? "bg-[#141b2d] text-white"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            <input
              type="date"
              title="Exact Date"
              value={exactDate}
              onChange={(e) => {
                setExactDate(e.target.value);
                setFromDate("");
                setToDate("");
                setPage(1);
              }}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs"
            />
            <span className="text-slate-400">or</span>
            <input
              type="date"
              title="From Date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setExactDate("");
                setPage(1);
              }}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs"
            />
            <span className="text-slate-400">to</span>
            <input
              type="date"
              title="To Date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setExactDate("");
                setPage(1);
              }}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs"
            />
          </div>
        </div>
      </SurfaceCard>

      {/* Combined Selected Team KPIs */}
      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
          <div className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)]">
            <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
              <span>Calls & Talk Time</span>
              <PhoneCall className="w-4 h-4 text-[#4C5CE5]" />
            </div>
            <p className="text-2xl font-bold text-[#141b2d] mt-1.5 tabular-nums">
              {summary.totalCalls.toLocaleString()}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1">
              <Timer className="w-3 h-3" />
              {formatDuration(summary.totalDurationSeconds)} •{" "}
              <span className="text-emerald-600 font-semibold">
                {summary.interestedCalls} interested
              </span>
            </p>
          </div>

          <div className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)]">
            <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
              <span>Assigned Leads Pool</span>
              <Users className="w-4 h-4 text-indigo-500" />
            </div>
            <p className="text-2xl font-bold text-[#141b2d] mt-1.5 tabular-nums">
              {summary.assignedLeads.toLocaleString()}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Untouched New: <strong>{summary.untouchedLeads}</strong> • Follow-ups:{" "}
              <strong className="text-[#4C5CE5]">{summary.pendingFollowUps}</strong>
            </p>
          </div>

          <div className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)]">
            <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
              <span>Files & Disbursals</span>
              <BadgeIndianRupee className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="text-2xl font-bold text-emerald-600 mt-1.5 tabular-nums">
              {formatCurrencyINR(summary.disbursedAmount)}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {summary.filesLoggedIn} logged • {summary.disbursedCount} disbursed
            </p>
          </div>

          <div className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)]">
            <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
              <span>Attendance & Punctuality</span>
              <MapPinCheck className="w-4 h-4 text-amber-600" />
            </div>
            <p className="text-2xl font-bold text-[#141b2d] mt-1.5 tabular-nums">
              {summary.presentDays} Present
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Late entries:{" "}
              <strong
                className={
                  summary.lateDays > 0 ? "text-amber-600" : "text-emerald-600"
                }
              >
                {summary.lateDays}
              </strong>{" "}
              • Recordings: {summary.recordingsCount}
            </p>
          </div>
        </div>
      )}

      {/* Side-by-Side Employee Comparison Scorecards */}
      <div className="mb-6">
        <h2 className="text-sm font-bold text-[#141b2d] mb-3">
          Employee-Wise Activity Scorecards ({scorecards.length})
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {scorecards.map((card) => {
            const connectRate =
              card.totalCalls > 0
                ? Math.round((card.connectedCalls / card.totalCalls) * 100)
                : 0;

            return (
              <SurfaceCard key={card._id} className="p-5 space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <AvatarInitials name={card.name} size="md" />
                    <div>
                      <h3 className="font-bold text-slate-900 text-sm">
                        {card.name}
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        {card.employeeCode} • {card.designation} • Shift{" "}
                        {card.shiftStart}–{card.shiftEnd}
                      </p>
                    </div>
                  </div>
                  <StatusBadge status={card.isActive ? "active" : "inactive"} />
                </div>

                {/* Calling Breakdown Bar */}
                <div className="p-3 rounded-2xl bg-[#F8FAFE] space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-700">
                      Calling Activity
                    </span>
                    <span className="font-bold text-[#4C5CE5] tabular-nums">
                      {card.totalCalls} calls ({formatDuration(card.totalDurationSeconds)})
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5 text-center text-[11px]">
                    <div className="p-1.5 rounded-xl bg-white border border-slate-100">
                      <p className="font-bold text-emerald-600 tabular-nums">
                        {card.interestedCalls}
                      </p>
                      <p className="text-[10px] text-slate-400">Interested</p>
                    </div>
                    <div className="p-1.5 rounded-xl bg-white border border-slate-100">
                      <p className="font-bold text-[#4C5CE5] tabular-nums">
                        {card.callBackCalls}
                      </p>
                      <p className="text-[10px] text-slate-400">Call Back</p>
                    </div>
                    <div className="p-1.5 rounded-xl bg-white border border-slate-100">
                      <p className="font-bold text-slate-800 tabular-nums">
                        {card.receivedCalls}
                      </p>
                      <p className="text-[10px] text-slate-400">Received</p>
                    </div>
                    <div className="p-1.5 rounded-xl bg-white border border-slate-100">
                      <p className="font-bold text-amber-600 tabular-nums">
                        {card.notReceivedCalls}
                      </p>
                      <p className="text-[10px] text-slate-400">No Ans</p>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Connect Rate: <strong>{connectRate}%</strong> • Pending
                    Follow-ups: <strong>{card.pendingFollowUps}</strong>
                  </p>
                </div>

                {/* Leads, Files & Attendance Grid */}
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="p-2.5 rounded-xl bg-slate-50">
                    <p className="text-[10px] font-bold uppercase text-slate-400">
                      Leads
                    </p>
                    <p className="font-bold text-slate-900 mt-0.5 tabular-nums">
                      {card.assignedLeads} total
                    </p>
                    <p className="text-[10px] text-slate-500">
                      {card.untouchedLeads} untouched
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-50">
                    <p className="text-[10px] font-bold uppercase text-slate-400">
                      Disbursal
                    </p>
                    <p className="font-bold text-emerald-700 mt-0.5 tabular-nums truncate">
                      {formatCurrencyINR(card.disbursedAmount)}
                    </p>
                    <p className="text-[10px] text-slate-500">
                      {card.filesLoggedIn} logged
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-50">
                    <p className="text-[10px] font-bold uppercase text-slate-400">
                      Attendance
                    </p>
                    <p className="font-bold text-slate-900 mt-0.5 tabular-nums">
                      {card.presentDays} present
                    </p>
                    <p className="text-[10px] text-amber-600">
                      {card.lateDays} late ({card.totalLateMinutes}m)
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                  <span className="text-[11px] text-slate-400 flex items-center gap-1">
                    <Mic className="w-3 h-3" /> {card.recordingsCount} rec •{" "}
                    <ArrowLeftRight className="w-3 h-3" /> {card.transfersIn}{" "}
                    transfers
                  </span>
                  {!(
                    selectedEmpIds.length === 1 && selectedEmpIds[0] === card._id
                  ) && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedEmpIds([card._id]);
                        setPage(1);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#EEF2FF] text-[#4C5CE5] font-bold hover:bg-indigo-100 cursor-pointer"
                    >
                      <Focus className="w-3 h-3" />
                      Focus {card.name.split(" ")[0]}
                    </button>
                  )}
                </div>
              </SurfaceCard>
            );
          })}
        </div>
      </div>

      {/* Detailed Activity Drilldown Tabs */}
      <SurfaceCard className="overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {[
              { key: "calls", label: "Call Logs & Remarks" },
              { key: "leads", label: "Assigned Leads" },
              { key: "files", label: "File Logins & Disbursals" },
              { key: "attendance", label: "Attendance & GPS" },
              { key: "recordings", label: "Recordings" },
              { key: "transfers", label: "Lead Transfers" },
            ].map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => {
                  setSection(t.key as typeof section);
                  setPage(1);
                }}
                className={`px-3.5 py-2 rounded-full text-xs font-bold cursor-pointer transition ${
                  section === t.key
                    ? "bg-[#4C5CE5] text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-[#EEF2FF]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <span className="text-xs text-slate-500 font-semibold">
            {(activity?.total || 0).toLocaleString()} records
          </span>
        </div>

        {loading ? (
          <div className="py-12 text-center text-slate-400 text-xs">
            Loading selected employee activity...
          </div>
        ) : !activity || activity.items.length === 0 ? (
          <EmptyState
            icon={PhoneCall}
            title="No activity records in this period"
            description="Try expanding the date range (Last 7 Days / This Month / All Time) or selecting more employees."
          />
        ) : (
          <div className="overflow-x-auto">
            {section === "calls" && (
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-5">Employee</th>
                    <th className="py-3 px-4">Candidate</th>
                    <th className="py-3 px-4">Product & Value</th>
                    <th className="py-3 px-4">Outcome</th>
                    <th className="py-3 px-4">Duration</th>
                    <th className="py-3 px-4">Remarks & Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {activity.items.map((raw) => {
                    const cand = raw.candidateId as
                      | { _id?: string; name?: string; phone?: string; productType?: string; requestedAmount?: number }
                      | undefined;
                    const emp = raw.employeeId as { name?: string } | undefined;
                    const prod = String(
                      raw.productType || cand?.productType || ""
                    );
                    const amt = Number(
                      raw.requestedAmount || cand?.requestedAmount || 0
                    );
                    return (
                      <tr key={String(raw._id)} className="hover:bg-slate-50/70">
                        <td className="py-3 px-5 font-bold text-slate-800">
                          {emp?.name || "—"}
                        </td>
                        <td className="py-3 px-4">
                          {cand?._id ? (
                            <Link
                              href={`/candidates/${cand._id}`}
                              className="font-bold text-[#4C5CE5] hover:underline"
                            >
                              {cand.name}
                            </Link>
                          ) : (
                            "—"
                          )}
                          <p className="text-[11px] text-slate-400 font-mono">
                            {cand?.phone}
                          </p>
                        </td>
                        <td className="py-3 px-4">
                          {prod || amt > 0
                            ? `${prod || "Discussed"} • ${formatCurrencyINR(amt)}`
                            : "—"}
                        </td>
                        <td className="py-3 px-4">
                          <StatusBadge status={String(raw.callStatus || "")} />
                        </td>
                        <td className="py-3 px-4 font-bold tabular-nums">
                          {formatDuration(Number(raw.durationSeconds || 0))}
                        </td>
                        <td className="py-3 px-4">
                          <p className="text-slate-700">
                            {String(raw.remarks || "—")}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            {formatDateTime(String(raw.callStartedAt || ""))}
                          </p>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

            {section === "leads" && (
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-5">Lead</th>
                    <th className="py-3 px-4">Assigned To</th>
                    <th className="py-3 px-4">Location</th>
                    <th className="py-3 px-4">Product & Value</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Total Calls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {activity.items.map((raw) => {
                    const emp = raw.assignedTo as { name?: string } | undefined;
                    return (
                      <tr key={String(raw._id)} className="hover:bg-slate-50/70">
                        <td className="py-3 px-5">
                          <Link
                            href={`/candidates/${String(raw._id)}`}
                            className="font-bold text-[#4C5CE5] hover:underline"
                          >
                            {String(raw.name || "")}
                          </Link>
                          <p className="text-[11px] font-mono text-slate-400">
                            {String(raw.phone || "")}
                          </p>
                        </td>
                        <td className="py-3 px-4 font-semibold">
                          {emp?.name || "—"}
                        </td>
                        <td className="py-3 px-4">{String(raw.city || "—")}</td>
                        <td className="py-3 px-4">
                          {raw.productType || Number(raw.requestedAmount || 0) > 0
                            ? `${String(raw.productType || "Discussed")} • ${formatCurrencyINR(Number(raw.requestedAmount || 0))}`
                            : "Pending Discussion"}
                        </td>
                        <td className="py-3 px-4">
                          <StatusBadge status={String(raw.status || "New")} />
                        </td>
                        <td className="py-3 px-4 font-bold tabular-nums">
                          {Number(raw.totalCalls || 0)} calls
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

            {section === "files" && (
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-5">Employee</th>
                    <th className="py-3 px-4">Candidate</th>
                    <th className="py-3 px-4">Bank / File #</th>
                    <th className="py-3 px-4">Login Amt</th>
                    <th className="py-3 px-4">Disbursed</th>
                    <th className="py-3 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {activity.items.map((raw) => {
                    const cand = raw.candidateId as { name?: string } | undefined;
                    const emp = raw.employeeId as { name?: string } | undefined;
                    return (
                      <tr key={String(raw._id)} className="hover:bg-slate-50/70">
                        <td className="py-3 px-5 font-bold">{emp?.name || "—"}</td>
                        <td className="py-3 px-4 font-semibold">
                          {cand?.name || "—"}
                        </td>
                        <td className="py-3 px-4">
                          {String(raw.bankOrNbfcName || "")} • #
                          {String(raw.fileNumber || "")}
                        </td>
                        <td className="py-3 px-4 tabular-nums">
                          {formatCurrencyINR(Number(raw.loginAmount || 0))}
                        </td>
                        <td className="py-3 px-4 font-bold text-emerald-700 tabular-nums">
                          {formatCurrencyINR(Number(raw.disbursedAmount || 0))}
                        </td>
                        <td className="py-3 px-4">
                          <StatusBadge
                            status={String(raw.disbursementStatus || "Pending")}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

            {section === "attendance" && (
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-5">Employee</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Punch In</th>
                    <th className="py-3 px-4">Punch Out</th>
                    <th className="py-3 px-4">Late</th>
                    <th className="py-3 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {activity.items.map((raw) => {
                    const emp = raw.employeeId as { name?: string } | undefined;
                    return (
                      <tr key={String(raw._id)} className="hover:bg-slate-50/70">
                        <td className="py-3 px-5 font-bold">{emp?.name || "—"}</td>
                        <td className="py-3 px-4 font-mono">
                          {String(raw.dateKey || "")}
                        </td>
                        <td className="py-3 px-4">
                          {raw.punchInTime
                            ? formatDateTime(String(raw.punchInTime))
                            : "—"}
                        </td>
                        <td className="py-3 px-4">
                          {raw.punchOutTime
                            ? formatDateTime(String(raw.punchOutTime))
                            : "Active"}
                        </td>
                        <td className="py-3 px-4">
                          {raw.isLate
                            ? `${Number(raw.lateByMinutes || 0)}m late`
                            : "On Time"}
                        </td>
                        <td className="py-3 px-4">
                          <StatusBadge status={String(raw.status || "Present")} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

            {section === "recordings" && (
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-5">Employee</th>
                    <th className="py-3 px-4">Candidate</th>
                    <th className="py-3 px-4">File & Duration</th>
                    <th className="py-3 px-4">Audio Player</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {activity.items.map((raw) => {
                    const cand = raw.candidateId as { name?: string; phone?: string } | undefined;
                    const emp = raw.employeeId as { name?: string } | undefined;
                    return (
                      <tr key={String(raw._id)} className="hover:bg-slate-50/70">
                        <td className="py-3 px-5 font-bold">{emp?.name || "—"}</td>
                        <td className="py-3 px-4">
                          {cand?.name || "—"} ({cand?.phone || ""})
                        </td>
                        <td className="py-3 px-4">
                          {String(raw.originalFileName || "audio")} •{" "}
                          {formatDuration(Number(raw.durationSeconds || 0))}
                        </td>
                        <td className="py-3 px-4">
                          <audio
                            controls
                            src={String(raw.audioUrl || "")}
                            className="h-8"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

            {section === "transfers" && (
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-5">Candidate</th>
                    <th className="py-3 px-4">From</th>
                    <th className="py-3 px-4">To</th>
                    <th className="py-3 px-4">Reason</th>
                    <th className="py-3 px-4">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {activity.items.map((raw) => {
                    const cand = raw.candidateId as { name?: string; phone?: string } | undefined;
                    const fromEmp = raw.fromEmployeeId as { name?: string } | null;
                    const toEmp = raw.toEmployeeId as { name?: string } | null;
                    return (
                      <tr key={String(raw._id)} className="hover:bg-slate-50/70">
                        <td className="py-3 px-5 font-bold">
                          {cand?.name || "—"} ({cand?.phone || ""})
                        </td>
                        <td className="py-3 px-4">
                          {fromEmp?.name || "Unassigned"}
                        </td>
                        <td className="py-3 px-4 font-semibold">
                          {toEmp?.name || "Unassigned"}
                        </td>
                        <td className="py-3 px-4">{String(raw.reason || "")}</td>
                        <td className="py-3 px-4">
                          {formatDateTime(String(raw.transferredAt || ""))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {activity && activity.totalPages > 1 && (
          <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/40 flex items-center justify-between text-xs text-slate-600">
            <span>
              Page <strong>{activity.page}</strong> of{" "}
              <strong>{activity.totalPages}</strong> (
              {activity.total.toLocaleString()} records)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="p-1.5 rounded-xl border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                disabled={page >= activity.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="p-1.5 rounded-xl border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </SurfaceCard>
    </AppShell>
  );
}
