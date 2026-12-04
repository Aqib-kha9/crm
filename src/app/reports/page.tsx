"use client";

import React, { useEffect, useState, useCallback, useMemo } from "react";
import Link from "next/link";
import {
  Download,
  PhoneCall,
  Users,
  IndianRupee,
  Mic,
  Search,
  BarChart3,
  Clock,
  FileSpreadsheet,
  ArrowRightLeft,
  RefreshCw,
  ClipboardCheck,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Calendar,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { AvatarInitials, EmptyState, SurfaceCard } from "@/components/UiPrimitives";
import { useAuth } from "@/components/AuthProvider";
import {
  api,
  exportToCsv,
  formatCurrencyINR,
  formatDateTime,
} from "@/lib/client-api";

type PeriodType =
  | "daily"
  | "yesterday"
  | "weekly"
  | "last30"
  | "monthly"
  | "lastMonth"
  | "custom";

type ReportTab =
  | "calling"
  | "status"
  | "files"
  | "attendance"
  | "transfers"
  | "swaps"
  | "recordings";

interface EmployeeOption {
  _id: string;
  name: string;
  employeeCode: string;
  isActive: boolean;
}

interface EmpCallingRow {
  _id: string;
  name: string;
  employeeCode: string;
  isActive: boolean;
  assignedLeads: number;
  totalCalls: number;
  totalDurationSeconds: number;
  receivedCalls: number;
  notReceivedCalls: number;
  busyCalls: number;
  switchedOffCalls: number;
  callBackCalls: number;
  interestedCalls: number;
  notInterestedCalls: number;
  filesLoggedIn: number;
  totalLoginAmount: number;
  disbursedFiles: number;
  disbursedAmount: number;
  pendingDisbursalAmount: number;
  attendanceDays: number;
  lateDays: number;
  workingMinutes: number;
}

interface ReportsResponse {
  period: string;
  startDate: string;
  endDate: string;
  summary: {
    totalCalls: number;
    totalTalkSeconds: number;
    receivedCalls: number;
    interestedCalls: number;
    notTakingCalls: number;
    totalLeadsInScope: number;
    filesCount: number;
    totalLoginAmount: number;
    disbursedCount: number;
    disbursedAmount: number;
    pendingDisbursalAmount: number;
    attendanceCount: number;
    lateCount: number;
    transfersCount: number;
    swapsCount: number;
    recordingsCount: number;
  };
  callingByStatus: Array<{
    _id: string;
    count: number;
    totalDurationSeconds: number;
  }>;
  employeeCallingReport: EmpCallingRow[];
  candidateStatusReport: Array<{ _id: string; count: number }>;
  transferReport: Array<{
    _id: string;
    candidateId?: { _id: string; name: string; phone: string };
    fromEmployeeId?: { name: string } | null;
    toEmployeeId?: { name: string } | null;
    transferType?: string;
    reason: string;
    transferredAt: string;
  }>;
  swapReport: Array<{
    _id: string;
    employee1Id?: { name: string };
    employee2Id?: { name: string };
    emp1ToEmp2Count: number;
    emp2ToEmp1Count: number;
    reason?: string;
    status: string;
    swappedAt: string;
  }>;
  fileLoginReport: Array<{
    _id: string;
    candidateId?: { _id: string; name: string; phone?: string };
    employeeId?: { name: string };
    bankOrNbfcName: string;
    fileNumber: string;
    loginAmount: number;
    loginStatus: string;
    disbursementStatus: string;
    disbursedAmount: number;
    loginDate?: string;
  }>;
  attendanceReport: Array<{
    _id: string;
    dateKey: string;
    employeeId?: { name: string; employeeCode: string };
    status: string;
    isLate: boolean;
    lateByMinutes: number;
    workingMinutes: number;
  }>;
  recordingsCount: number;
  recordingsReport?: Array<{
    _id: string;
    candidateId?: { _id: string; name: string; phone: string };
    employeeId?: { name: string; employeeCode: string };
    originalFileName: string;
    durationSeconds: number;
    recordedAt: string;
    audioUrl: string;
  }>;
  dailyTrend?: Array<{
    _id: string;
    total: number;
    received: number;
    interested: number;
    notTaking: number;
  }>;
}

const PERIOD_OPTIONS: { id: PeriodType; label: string }[] = [
  { id: "daily", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "weekly", label: "7 Days" },
  { id: "last30", label: "30 Days" },
  { id: "monthly", label: "This Month" },
  { id: "lastMonth", label: "Last Month" },
  { id: "custom", label: "Custom" },
];

function formatMinutesReadable(totalSeconds: number) {
  const mins = Math.round(totalSeconds / 60);
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${m}m`;
}

export default function ReportsPage() {
  const { user, loading: authLoading } = useAuth();
  const isAdmin = user?.role === "admin";

  const [period, setPeriod] = useState<PeriodType>("monthly");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [tab, setTab] = useState<ReportTab>("calling");

  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [selectedEmpIds, setSelectedEmpIds] = useState<string[]>([]);

  const [data, setData] = useState<ReportsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // Per-tab search, sort & pagination
  const [tableSearch, setTableSearch] = useState("");
  const [empSort, setEmpSort] = useState<
    "calls" | "disbursed" | "interested" | "connect" | "name"
  >("calls");
  const [attFilter, setAttFilter] = useState<"all" | "Present" | "Late" | "Half Day">(
    "all"
  );
  const [fileFilter, setFileFilter] = useState<"all" | "Disbursed" | "Pending">("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const loadEmployees = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const res = await api.get<{ employees: EmployeeOption[] }>(
        "/api/employees?role=employee"
      );
      setEmployees(res.employees || []);
    } catch {
      // ignore
    }
  }, [isAdmin]);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ period });
      if (period === "custom" && startDate) qs.set("startDate", startDate);
      if (period === "custom" && endDate) qs.set("endDate", endDate);
      if (isAdmin && selectedEmpIds.length > 0) {
        qs.set("employeeIds", selectedEmpIds.join(","));
      }
      const res = await api.get<ReportsResponse>(`/api/reports?${qs.toString()}`);
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [period, startDate, endDate, isAdmin, selectedEmpIds]);

  useEffect(() => {
    if (!authLoading) {
      loadEmployees();
    }
  }, [authLoading, loadEmployees]);

  useEffect(() => {
    if (!authLoading) {
      loadReports();
    }
  }, [authLoading, loadReports]);

  useEffect(() => {
    setPage(1);
    setTableSearch("");
  }, [tab, period, selectedEmpIds]);

  const toggleEmpFilter = (id: string) => {
    setSelectedEmpIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  // Filtered & sorted collections for current tab
  const filteredEmployeesReport = useMemo(() => {
    const rows = data?.employeeCallingReport || [];
    const q = tableSearch.trim().toLowerCase();
    const filtered = q
      ? rows.filter(
          (r) =>
            r.name.toLowerCase().includes(q) ||
            r.employeeCode.toLowerCase().includes(q)
        )
      : rows;

    return [...filtered].sort((a, b) => {
      if (empSort === "disbursed") {
        return b.disbursedAmount - a.disbursedAmount || b.totalLoginAmount - a.totalLoginAmount;
      }
      if (empSort === "interested") return b.interestedCalls - a.interestedCalls;
      if (empSort === "connect") {
        const ra = a.totalCalls > 0 ? a.receivedCalls / a.totalCalls : 0;
        const rb = b.totalCalls > 0 ? b.receivedCalls / b.totalCalls : 0;
        return rb - ra;
      }
      if (empSort === "name") return a.name.localeCompare(b.name);
      return b.totalCalls - a.totalCalls;
    });
  }, [data?.employeeCallingReport, tableSearch, empSort]);

  const filteredFiles = useMemo(() => {
    const rows = data?.fileLoginReport || [];
    const q = tableSearch.trim().toLowerCase();
    return rows.filter((f) => {
      if (fileFilter !== "all" && f.disbursementStatus !== fileFilter) return false;
      if (!q) return true;
      const hay = [
        f.candidateId?.name || "",
        f.employeeId?.name || "",
        f.bankOrNbfcName,
        f.fileNumber,
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [data?.fileLoginReport, tableSearch, fileFilter]);

  const filteredAttendance = useMemo(() => {
    const rows = data?.attendanceReport || [];
    const q = tableSearch.trim().toLowerCase();
    return rows.filter((a) => {
      if (attFilter !== "all" && a.status !== attFilter) return false;
      if (!q) return true;
      return (
        (a.employeeId?.name || "").toLowerCase().includes(q) ||
        a.dateKey.includes(q)
      );
    });
  }, [data?.attendanceReport, tableSearch, attFilter]);

  const filteredTransfers = useMemo(() => {
    const rows = data?.transferReport || [];
    const q = tableSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((t) =>
      [
        t.candidateId?.name || "",
        t.candidateId?.phone || "",
        t.fromEmployeeId?.name || "Unassigned",
        t.toEmployeeId?.name || "Unassigned",
        t.reason,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }, [data?.transferReport, tableSearch]);

  const filteredSwaps = useMemo(() => {
    const rows = data?.swapReport || [];
    const q = tableSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((s) =>
      [
        s.employee1Id?.name || "",
        s.employee2Id?.name || "",
        s.reason || "",
        s.status,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }, [data?.swapReport, tableSearch]);

  const filteredRecordings = useMemo(() => {
    const rows = data?.recordingsReport || [];
    const q = tableSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      [
        r.candidateId?.name || "",
        r.candidateId?.phone || "",
        r.employeeId?.name || "",
        r.originalFileName,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }, [data?.recordingsReport, tableSearch]);

  const activeListLength =
    tab === "files"
      ? filteredFiles.length
      : tab === "attendance"
        ? filteredAttendance.length
        : tab === "transfers"
          ? filteredTransfers.length
          : tab === "swaps"
            ? filteredSwaps.length
            : tab === "recordings"
              ? filteredRecordings.length
              : 0;

  const totalPages = Math.max(1, Math.ceil(activeListLength / pageSize));
  const safePage = Math.min(page, totalPages);

  const exportExecutiveSummaryCsv = () => {
    if (!data) return;
    exportToCsv(
      `executive_team_summary_${period}.csv`,
      data.employeeCallingReport.map((r) => ({
        Code: r.employeeCode,
        Employee: r.name,
        AssignedLeads: r.assignedLeads,
        TotalCalls: r.totalCalls,
        ReceivedCalls: r.receivedCalls,
        ConnectRatePct:
          r.totalCalls > 0 ? Math.round((r.receivedCalls / r.totalCalls) * 100) : 0,
        TalkMinutes: Math.round(r.totalDurationSeconds / 60),
        InterestedCalls: r.interestedCalls,
        CallBackCalls: r.callBackCalls,
        NotTakingCalls: r.notReceivedCalls + r.busyCalls + r.switchedOffCalls,
        FilesLoggedIn: r.filesLoggedIn,
        LoginAmountINR: r.totalLoginAmount,
        DisbursedFiles: r.disbursedFiles,
        DisbursedAmountINR: r.disbursedAmount,
        PendingDisbursalINR: r.pendingDisbursalAmount,
        AttendanceDays: r.attendanceDays,
        LateDays: r.lateDays,
      }))
    );
  };

  const handleExportActiveTab = () => {
    if (!data) return;
    if (tab === "calling") {
      exportExecutiveSummaryCsv();
    } else if (tab === "status") {
      exportToCsv(
        `candidate-status-report-${period}.csv`,
        data.candidateStatusReport.map((s) => ({ Status: s._id, Count: s.count }))
      );
    } else if (tab === "files") {
      exportToCsv(
        `file-disbursement-report-${period}.csv`,
        filteredFiles.map((f) => ({
          Candidate: f.candidateId?.name || "",
          Employee: f.employeeId?.name || "",
          Bank: f.bankOrNbfcName,
          FileNumber: f.fileNumber,
          LoginAmount: f.loginAmount,
          LoginStatus: f.loginStatus,
          DisbursementStatus: f.disbursementStatus,
          DisbursedAmount: f.disbursedAmount,
        }))
      );
    } else if (tab === "attendance") {
      exportToCsv(
        `attendance-report-${period}.csv`,
        filteredAttendance.map((a) => ({
          Date: a.dateKey,
          Employee: a.employeeId?.name || "",
          Status: a.status,
          Late: a.isLate ? "Yes" : "No",
          LateMinutes: a.lateByMinutes,
          WorkingMinutes: a.workingMinutes,
        }))
      );
    } else if (tab === "transfers") {
      exportToCsv(
        `transfers-report-${period}.csv`,
        filteredTransfers.map((t) => ({
          Candidate: t.candidateId?.name || "",
          Phone: t.candidateId?.phone || "",
          From: t.fromEmployeeId?.name || "Unassigned Pool",
          To: t.toEmployeeId?.name || "Unassigned Pool",
          Reason: t.reason,
          Date: formatDateTime(t.transferredAt),
        }))
      );
    } else if (tab === "swaps") {
      exportToCsv(
        `swaps-report-${period}.csv`,
        filteredSwaps.map((s) => ({
          Employee1: s.employee1Id?.name || "",
          Emp1ToEmp2Count: s.emp1ToEmp2Count,
          Employee2: s.employee2Id?.name || "",
          Emp2ToEmp1Count: s.emp2ToEmp1Count,
          Reason: s.reason || "",
          Status: s.status,
          SwappedAt: formatDateTime(s.swappedAt),
        }))
      );
    } else if (tab === "recordings") {
      exportToCsv(
        `recordings-report-${period}.csv`,
        filteredRecordings.map((r) => ({
          Candidate: r.candidateId?.name || "",
          Phone: r.candidateId?.phone || "",
          Employee: r.employeeId?.name || "",
          FileName: r.originalFileName,
          DurationSeconds: r.durationSeconds,
          RecordedAt: formatDateTime(r.recordedAt),
          AudioURL: r.audioUrl,
        }))
      );
    }
  };

  const summary = data?.summary;
  const connectRate =
    summary && summary.totalCalls > 0
      ? Math.round((summary.receivedCalls / summary.totalCalls) * 100)
      : 0;
  const maxTrendCalls = Math.max(
    1,
    ...(data?.dailyTrend || []).map((d) => d.total)
  );

  return (
    <AppShell
      title="Reports & Analytics"
      subtitle={
        data
          ? `${new Date(data.startDate).toLocaleDateString("en-IN", {
              day: "2-digit",
              month: "short",
              year: "numeric",
            })} – ${new Date(data.endDate).toLocaleDateString("en-IN", {
              day: "2-digit",
              month: "short",
              year: "numeric",
            })} • ${summary?.totalCalls ?? 0} calls • ${summary?.recordingsCount ?? 0} recordings`
          : "Daily, weekly, monthly & custom executive insights"
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportExecutiveSummaryCsv}
            disabled={!data}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white hover:bg-[#EEF2FF] text-[#4C5CE5] text-xs font-semibold shadow-2xs disabled:opacity-50 cursor-pointer transition"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Executive Summary CSV
          </button>
          <button
            type="button"
            onClick={handleExportActiveTab}
            disabled={!data}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#4C5CE5] hover:bg-[#3e4ed6] text-white text-xs font-semibold shadow-sm disabled:opacity-50 cursor-pointer transition"
          >
            <Download className="w-3.5 h-3.5" />
            Export Active Tab
          </button>
        </div>
      }
    >
      {/* Period & Employee Filter Controls */}
      <SurfaceCard className="p-4 mb-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <Calendar className="w-4 h-4 text-[#4C5CE5] mr-1" />
            {PERIOD_OPTIONS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriod(p.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition ${
                  period === p.id
                    ? "bg-[#4C5CE5] text-white shadow-2xs"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200/70"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {period === "custom" && (
            <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl">
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="text-xs bg-transparent outline-none font-semibold text-slate-700"
              />
              <span className="text-xs text-slate-400">to</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="text-xs bg-transparent outline-none font-semibold text-slate-700"
              />
            </div>
          )}
        </div>

        {isAdmin && employees.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mr-1">
              Employee Scope:
            </span>
            <button
              type="button"
              onClick={() => setSelectedEmpIds([])}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                selectedEmpIds.length === 0
                  ? "bg-[#141b2d] text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              All Team ({employees.length})
            </button>
            {employees.map((e) => {
              const active = selectedEmpIds.includes(e._id);
              return (
                <button
                  key={e._id}
                  type="button"
                  onClick={() => toggleEmpFilter(e._id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition ${
                    active
                      ? "bg-[#4C5CE5] text-white"
                      : "bg-slate-50 border border-slate-200 text-slate-600 hover:border-indigo-300"
                  }`}
                >
                  {e.name}
                </button>
              );
            })}
          </div>
        )}
      </SurfaceCard>

      {/* Top Executive KPI Strip (Always Visible) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <button
          type="button"
          onClick={() => setTab("calling")}
          className={`text-left p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)] border transition cursor-pointer ${
            tab === "calling" ? "border-[#4C5CE5]/50 ring-2 ring-[#4C5CE5]/10" : "border-white"
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Calling Output</span>
            <PhoneCall className="w-4 h-4 text-[#4C5CE5]" />
          </div>
          <p className="text-2xl font-bold text-[#141b2d] mt-1.5 tabular-nums">
            {(summary?.totalCalls ?? 0).toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            <strong className="text-emerald-700">{summary?.receivedCalls ?? 0}</strong>{" "}
            received ({connectRate}%) •{" "}
            {formatMinutesReadable(summary?.totalTalkSeconds ?? 0)} talk
          </p>
        </button>

        <button
          type="button"
          onClick={() => setTab("status")}
          className={`text-left p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)] border transition cursor-pointer ${
            tab === "status" ? "border-violet-400 ring-2 ring-violet-500/15" : "border-white"
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Interested & Pipeline</span>
            <Users className="w-4 h-4 text-violet-600" />
          </div>
          <p className="text-2xl font-bold text-violet-700 mt-1.5 tabular-nums">
            {(summary?.interestedCalls ?? 0).toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Not-Taking: <strong className="text-amber-700">{summary?.notTakingCalls ?? 0}</strong>{" "}
            • {summary?.totalLeadsInScope ?? 0} total leads
          </p>
        </button>

        <button
          type="button"
          onClick={() => setTab("files")}
          className={`text-left p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)] border transition cursor-pointer ${
            tab === "files" ? "border-emerald-400 ring-2 ring-emerald-500/15" : "border-white"
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Disbursed & File Logins</span>
            <IndianRupee className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold text-emerald-700 mt-1.5 tabular-nums">
            {formatCurrencyINR(summary?.disbursedAmount ?? 0)}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {summary?.disbursedCount ?? 0} disbursed / {summary?.filesCount ?? 0} files (Login{" "}
            {formatCurrencyINR(summary?.totalLoginAmount ?? 0)})
          </p>
        </button>

        <button
          type="button"
          onClick={() => setTab("attendance")}
          className={`text-left p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)] border transition cursor-pointer ${
            tab === "attendance" || tab === "recordings"
              ? "border-amber-400 ring-2 ring-amber-500/15"
              : "border-white"
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Attendance & Audio</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-bold text-[#141b2d] mt-1.5 tabular-nums">
            {summary?.attendanceCount ?? 0}{" "}
            <span className="text-xs font-semibold text-amber-700">
              ({summary?.lateCount ?? 0} late)
            </span>
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1">
            <Mic className="w-3 h-3" />
            {summary?.recordingsCount ?? 0} recordings • {summary?.transfersCount ?? 0} transfers
          </p>
        </button>
      </div>

      {/* Section Tabs + Search Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="inline-flex flex-wrap gap-1 p-1.5 rounded-2xl bg-white shadow-2xs">
          {(
            [
              { id: "calling", label: "Employee & Calling" },
              { id: "status", label: "Candidate Status" },
              { id: "files", label: `File Login (${summary?.filesCount ?? 0})` },
              { id: "attendance", label: `Attendance (${summary?.attendanceCount ?? 0})` },
              { id: "transfers", label: `Transfers (${summary?.transfersCount ?? 0})` },
              { id: "swaps", label: `Swap Shift (${summary?.swapsCount ?? 0})` },
              { id: "recordings", label: `Recordings (${summary?.recordingsCount ?? 0})` },
            ] as { id: ReportTab; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                tab === t.id
                  ? "bg-[#4C5CE5] text-white shadow-2xs"
                  : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab !== "status" && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                value={tableSearch}
                onChange={(e) => {
                  setTableSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search in this report..."
                className="pl-8 pr-3 py-2 rounded-xl bg-white border border-slate-200 text-xs w-52 shadow-2xs"
              />
            </div>

            {tab === "calling" && (
              <select
                value={empSort}
                onChange={(e) => setEmpSort(e.target.value as typeof empSort)}
                className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 shadow-2xs"
              >
                <option value="calls">Sort: Most Calls</option>
                <option value="disbursed">Sort: Highest Disbursed ₹</option>
                <option value="interested">Sort: Most Interested</option>
                <option value="connect">Sort: Best Connect Rate %</option>
                <option value="name">Sort: Name A–Z</option>
              </select>
            )}

            {tab === "files" && (
              <select
                value={fileFilter}
                onChange={(e) => {
                  setFileFilter(e.target.value as typeof fileFilter);
                  setPage(1);
                }}
                className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 shadow-2xs"
              >
                <option value="all">All Disbursements</option>
                <option value="Disbursed">Disbursed Only</option>
                <option value="Pending">Pending Only</option>
              </select>
            )}

            {tab === "attendance" && (
              <select
                value={attFilter}
                onChange={(e) => {
                  setAttFilter(e.target.value as typeof attFilter);
                  setPage(1);
                }}
                className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 shadow-2xs"
              >
                <option value="all">All Status</option>
                <option value="Present">Present</option>
                <option value="Late">Late</option>
                <option value="Half Day">Half Day</option>
              </select>
            )}
          </div>
        )}
      </div>

      {/* Report Content */}
      {loading || !data ? (
        <SurfaceCard className="p-12 text-center text-slate-400 text-xs">
          Generating reports & analytics...
        </SurfaceCard>
      ) : tab === "calling" ? (
        <div className="space-y-5">
          {/* Call Outcomes Breakdown */}
          {data.callingByStatus.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {data.callingByStatus.map((c) => {
                const pct =
                  summary && summary.totalCalls > 0
                    ? Math.round((c.count / summary.totalCalls) * 100)
                    : 0;
                return (
                  <SurfaceCard key={c._id} className="p-4">
                    <div className="flex items-center justify-between gap-1">
                      <StatusBadge status={c._id} />
                      <span className="text-[11px] font-bold text-slate-400">
                        {pct}%
                      </span>
                    </div>
                    <p className="text-2xl font-bold text-[#141b2d] mt-2 tabular-nums">
                      {c.count}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {formatMinutesReadable(c.totalDurationSeconds)} talk time
                    </p>
                  </SurfaceCard>
                );
              })}
            </div>
          )}

          {/* Daily Call Trend Visual Bar Chart */}
          {data.dailyTrend && data.dailyTrend.length > 0 && (
            <SurfaceCard className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div>
                  <h3 className="text-sm font-bold text-[#141b2d] flex items-center gap-1.5">
                    <BarChart3 className="w-4 h-4 text-[#4C5CE5]" />
                    Daily Calling & Connect Trend
                  </h3>
                  <p className="text-xs text-slate-500">
                    Day-by-day call volume vs Received & Interested calls
                  </p>
                </div>
                <div className="flex items-center gap-3 text-[11px] font-semibold text-slate-600">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#4C5CE5]" /> Total
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" /> Received
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-amber-400" /> Not Taking
                  </span>
                </div>
              </div>

              <div className="flex items-end gap-2 overflow-x-auto pb-2 pt-2">
                {data.dailyTrend.map((d) => {
                  const totalH = Math.max(8, Math.round((d.total / maxTrendCalls) * 110));
                  const recH = Math.round((d.received / maxTrendCalls) * 110);
                  const notH = Math.round((d.notTaking / maxTrendCalls) * 110);
                  return (
                    <div
                      key={d._id}
                      className="flex flex-col items-center min-w-12 flex-1"
                      title={`${d._id}: ${d.total} calls (${d.received} received, ${d.interested} interested, ${d.notTaking} not-taking)`}
                    >
                      <span className="text-[10px] font-bold text-slate-700 mb-1">
                        {d.total}
                      </span>
                      <div className="flex items-end gap-0.5 h-28">
                        <div
                          className="w-2.5 rounded-t bg-[#4C5CE5]/85"
                          style={{ height: `${totalH}px` }}
                        />
                        <div
                          className="w-2.5 rounded-t bg-emerald-500"
                          style={{ height: `${Math.max(2, recH)}px` }}
                        />
                        <div
                          className="w-2.5 rounded-t bg-amber-400"
                          style={{ height: `${Math.max(2, notH)}px` }}
                        />
                      </div>
                      <span className="text-[10px] text-slate-500 mt-1.5 font-mono">
                        {d._id.slice(5)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </SurfaceCard>
          )}

          {/* Employee Executive Calling Table */}
          <SurfaceCard className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-3.5 px-5">Employee</th>
                  <th className="py-3.5 px-3">Leads</th>
                  <th className="py-3.5 px-3">Calls</th>
                  <th className="py-3.5 px-3">Received (%)</th>
                  <th className="py-3.5 px-3">Not-Taking</th>
                  <th className="py-3.5 px-3">Interested</th>
                  <th className="py-3.5 px-3">Talk Time</th>
                  <th className="py-3.5 px-3">Files Logged</th>
                  <th className="py-3.5 px-4">Actual Disbursed</th>
                  <th className="py-3.5 px-5 text-right">Review</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredEmployeesReport.length === 0 ? (
                  <tr>
                    <td colSpan={10}>
                      <EmptyState
                        icon={Users}
                        title="No employee data in range"
                        description="Adjust date range or employee filter."
                      />
                    </td>
                  </tr>
                ) : (
                  filteredEmployeesReport.map((r) => {
                    const empRate =
                      r.totalCalls > 0
                        ? Math.round((r.receivedCalls / r.totalCalls) * 100)
                        : 0;
                    const notTaking =
                      r.notReceivedCalls + r.busyCalls + r.switchedOffCalls;
                    return (
                      <tr key={r._id} className="hover:bg-slate-50/70">
                        <td className="py-3.5 px-5">
                          <div className="flex items-center gap-2.5">
                            <AvatarInitials name={r.name} size="sm" />
                            <div>
                              <p className="font-bold text-slate-900">{r.name}</p>
                              <p className="text-[10px] font-mono text-slate-400">
                                {r.employeeCode} • {r.attendanceDays}d att (
                                {r.lateDays} late)
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-3 font-bold tabular-nums">
                          {r.assignedLeads}
                        </td>
                        <td className="py-3.5 px-3 font-bold tabular-nums">
                          {r.totalCalls}
                        </td>
                        <td className="py-3.5 px-3 text-emerald-700 font-bold tabular-nums">
                          {r.receivedCalls}{" "}
                          <span className="text-[10px] text-slate-400 font-normal">
                            ({empRate}%)
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-amber-700 font-semibold tabular-nums">
                          {notTaking}
                        </td>
                        <td className="py-3.5 px-3 text-[#4C5CE5] font-bold tabular-nums">
                          {r.interestedCalls}
                        </td>
                        <td className="py-3.5 px-3 text-slate-600 tabular-nums">
                          {formatMinutesReadable(r.totalDurationSeconds)}
                        </td>
                        <td className="py-3.5 px-3 tabular-nums">
                          <p className="font-bold text-slate-800">{r.filesLoggedIn}</p>
                          <p className="text-[10px] text-slate-400">
                            {formatCurrencyINR(r.totalLoginAmount)}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 tabular-nums">
                          <p className="font-bold text-emerald-700">
                            {r.disbursedFiles} ({formatCurrencyINR(r.disbursedAmount)})
                          </p>
                          {r.pendingDisbursalAmount > 0 && (
                            <p className="text-[10px] text-amber-700">
                              Pending: {formatCurrencyINR(r.pendingDisbursalAmount)}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          <Link
                            href={`/employees/activity?employees=${r._id}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#EEF2FF] text-[#4C5CE5] hover:bg-indigo-100 text-[11px] font-bold"
                          >
                            <ClipboardCheck className="w-3.5 h-3.5" />
                            Activity
                          </Link>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </SurfaceCard>
        </div>
      ) : tab === "status" ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {data.candidateStatusReport.length === 0 ? (
            <div className="col-span-full">
              <SurfaceCard className="p-6">
                <EmptyState
                  icon={Users}
                  title="No leads found"
                  description="No leads match your current employee scope."
                />
              </SurfaceCard>
            </div>
          ) : (
            data.candidateStatusReport.map((s) => {
              const pct =
                summary && summary.totalLeadsInScope > 0
                  ? Math.round((s.count / summary.totalLeadsInScope) * 100)
                  : 0;
              return (
                <Link key={s._id} href={`/candidates?status=${encodeURIComponent(s._id)}`}>
                  <SurfaceCard className="p-5 hover:border-indigo-200 transition h-full">
                    <div className="flex items-center justify-between">
                      <StatusBadge status={s._id} />
                      <span className="text-xs font-bold text-slate-400">{pct}%</span>
                    </div>
                    <p className="text-3xl font-bold text-[#141b2d] mt-3 tabular-nums">
                      {s.count.toLocaleString()}
                    </p>
                    <div className="w-full h-1.5 bg-slate-100 rounded-full mt-3 overflow-hidden">
                      <div
                        className="h-full bg-[#4C5CE5] rounded-full"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </SurfaceCard>
                </Link>
              );
            })
          )}
        </div>
      ) : tab === "files" ? (
        <ReportTableShell
          totalCount={filteredFiles.length}
          page={safePage}
          pageSize={pageSize}
          totalPages={totalPages}
          setPage={setPage}
          setPageSize={setPageSize}
        >
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-3.5 px-5">Candidate</th>
                <th className="py-3.5 px-4">Employee</th>
                <th className="py-3.5 px-4">Bank / File No</th>
                <th className="py-3.5 px-4">Login Amt</th>
                <th className="py-3.5 px-4">Login Status</th>
                <th className="py-3.5 px-5">Disbursement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredFiles.length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    <EmptyState
                      icon={FileSpreadsheet}
                      title="No file logins in range"
                      description="Adjust date range or status filters."
                    />
                  </td>
                </tr>
              ) : (
                filteredFiles
                  .slice((safePage - 1) * pageSize, safePage * pageSize)
                  .map((f) => (
                    <tr key={f._id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-5 font-bold">
                        {f.candidateId ? (
                          <Link
                            href={`/candidates/${f.candidateId._id}`}
                            className="text-slate-900 hover:text-[#4C5CE5]"
                          >
                            {f.candidateId.name}
                          </Link>
                        ) : (
                          "Candidate"
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600">{f.employeeId?.name}</td>
                      <td className="py-3.5 px-4">
                        <span className="font-semibold text-slate-800">
                          {f.bankOrNbfcName}
                        </span>{" "}
                        <span className="text-slate-400 font-mono">#{f.fileNumber}</span>
                      </td>
                      <td className="py-3.5 px-4 font-semibold tabular-nums">
                        {formatCurrencyINR(f.loginAmount)}
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusBadge status={f.loginStatus} />
                      </td>
                      <td className="py-3.5 px-5">
                        <div className="flex items-center gap-2">
                          <StatusBadge status={f.disbursementStatus} />
                          <span className="font-bold text-emerald-700 tabular-nums">
                            {formatCurrencyINR(f.disbursedAmount)}
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))
              )}
            </tbody>
          </table>
        </ReportTableShell>
      ) : tab === "attendance" ? (
        <ReportTableShell
          totalCount={filteredAttendance.length}
          page={safePage}
          pageSize={pageSize}
          totalPages={totalPages}
          setPage={setPage}
          setPageSize={setPageSize}
        >
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-3.5 px-5">Date</th>
                <th className="py-3.5 px-4">Employee</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4">Punctuality</th>
                <th className="py-3.5 px-5">Working Hours</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredAttendance.length === 0 ? (
                <tr>
                  <td colSpan={5}>
                    <EmptyState
                      icon={Clock}
                      title="No attendance records in range"
                      description="Try selecting a wider period or employee scope."
                    />
                  </td>
                </tr>
              ) : (
                filteredAttendance
                  .slice((safePage - 1) * pageSize, safePage * pageSize)
                  .map((a) => (
                    <tr key={a._id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-5 font-mono font-semibold">{a.dateKey}</td>
                      <td className="py-3.5 px-4 font-bold text-slate-900">
                        {a.employeeId?.name}{" "}
                        <span className="text-slate-400 font-normal">
                          ({a.employeeId?.employeeCode})
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusBadge status={a.status} />
                      </td>
                      <td className="py-3.5 px-4">
                        {a.isLate ? (
                          <span className="text-amber-700 font-semibold">
                            Late by {a.lateByMinutes} mins
                          </span>
                        ) : (
                          <span className="text-emerald-700 font-semibold">On Time</span>
                        )}
                      </td>
                      <td className="py-3.5 px-5 tabular-nums font-semibold">
                        {Math.floor(a.workingMinutes / 60)}h {a.workingMinutes % 60}m
                      </td>
                    </tr>
                  ))
              )}
            </tbody>
          </table>
        </ReportTableShell>
      ) : tab === "transfers" ? (
        <ReportTableShell
          totalCount={filteredTransfers.length}
          page={safePage}
          pageSize={pageSize}
          totalPages={totalPages}
          setPage={setPage}
          setPageSize={setPageSize}
        >
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-3.5 px-5">Lead</th>
                <th className="py-3.5 px-4">From</th>
                <th className="py-3.5 px-4">To</th>
                <th className="py-3.5 px-4">Reason</th>
                <th className="py-3.5 px-5">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredTransfers.length === 0 ? (
                <tr>
                  <td colSpan={5}>
                    <EmptyState
                      icon={ArrowRightLeft}
                      title="No transfers in range"
                      description="Lead reassignment logs in this period will show here."
                    />
                  </td>
                </tr>
              ) : (
                filteredTransfers
                  .slice((safePage - 1) * pageSize, safePage * pageSize)
                  .map((t) => (
                    <tr key={t._id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-5 font-bold">
                        {t.candidateId ? (
                          <Link
                            href={`/candidates/${t.candidateId._id}`}
                            className="text-slate-900 hover:text-[#4C5CE5]"
                          >
                            {t.candidateId.name}
                          </Link>
                        ) : (
                          "Lead"
                        )}
                        <p className="text-[10px] text-slate-400 font-mono font-normal">
                          {t.candidateId?.phone}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-slate-600">
                        {t.fromEmployeeId?.name || "Unassigned Pool"}
                      </td>
                      <td className="py-3.5 px-4 font-bold text-[#4C5CE5]">
                        {t.toEmployeeId?.name || "Unassigned Pool"}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600">{t.reason}</td>
                      <td className="py-3.5 px-5 text-slate-500">
                        {formatDateTime(t.transferredAt)}
                      </td>
                    </tr>
                  ))
              )}
            </tbody>
          </table>
        </ReportTableShell>
      ) : tab === "swaps" ? (
        <ReportTableShell
          totalCount={filteredSwaps.length}
          page={safePage}
          pageSize={pageSize}
          totalPages={totalPages}
          setPage={setPage}
          setPageSize={setPageSize}
        >
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-3.5 px-5">Exchange Summary</th>
                <th className="py-3.5 px-4">Reason</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-5">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredSwaps.length === 0 ? (
                <tr>
                  <td colSpan={4}>
                    <EmptyState
                      icon={RefreshCw}
                      title="No swap exchanges in range"
                      description="Swap Shift & smart redistribution logs appear here."
                    />
                  </td>
                </tr>
              ) : (
                filteredSwaps
                  .slice((safePage - 1) * pageSize, safePage * pageSize)
                  .map((s) => (
                    <tr key={s._id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-5 font-bold text-slate-900">
                        {s.employee1Id?.name || "Emp 1"} ({s.emp1ToEmp2Count}) ↔{" "}
                        {s.employee2Id?.name || "Emp 2"} ({s.emp2ToEmp1Count})
                      </td>
                      <td className="py-3.5 px-4 text-slate-600">{s.reason || "—"}</td>
                      <td className="py-3.5 px-4">
                        <StatusBadge status={s.status} />
                      </td>
                      <td className="py-3.5 px-5 text-slate-500">
                        {formatDateTime(s.swappedAt)}
                      </td>
                    </tr>
                  ))
              )}
            </tbody>
          </table>
        </ReportTableShell>
      ) : (
        <ReportTableShell
          totalCount={filteredRecordings.length}
          page={safePage}
          pageSize={pageSize}
          totalPages={totalPages}
          setPage={setPage}
          setPageSize={setPageSize}
        >
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-3.5 px-5">Candidate</th>
                <th className="py-3.5 px-4">Employee</th>
                <th className="py-3.5 px-4">Audio Playback</th>
                <th className="py-3.5 px-4">Duration</th>
                <th className="py-3.5 px-5">Recorded At</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredRecordings.length === 0 ? (
                <tr>
                  <td colSpan={5}>
                    <EmptyState
                      icon={Mic}
                      title="No recordings in range"
                      description="Uploaded or synced call recordings in this period will show here."
                    />
                  </td>
                </tr>
              ) : (
                filteredRecordings
                  .slice((safePage - 1) * pageSize, safePage * pageSize)
                  .map((r) => (
                    <tr key={r._id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-5 font-bold">
                        {r.candidateId ? (
                          <Link
                            href={`/candidates/${r.candidateId._id}`}
                            className="text-slate-900 hover:text-[#4C5CE5]"
                          >
                            {r.candidateId.name}
                          </Link>
                        ) : (
                          "Candidate"
                        )}
                        <p className="text-[10px] text-slate-400 font-mono font-normal">
                          {r.candidateId?.phone}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-slate-700">
                        {r.employeeId?.name}
                      </td>
                      <td className="py-3.5 px-4">
                        <audio controls preload="none" src={r.audioUrl} className="h-8 w-56" />
                      </td>
                      <td className="py-3.5 px-4 font-mono">{r.durationSeconds}s</td>
                      <td className="py-3.5 px-5 text-slate-500">
                        {formatDateTime(r.recordedAt)}
                      </td>
                    </tr>
                  ))
              )}
            </tbody>
          </table>
        </ReportTableShell>
      )}
    </AppShell>
  );
}

function ReportTableShell({
  children,
  totalCount,
  page,
  pageSize,
  totalPages,
  setPage,
  setPageSize,
}: {
  children: React.ReactNode;
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  setPage: React.Dispatch<React.SetStateAction<number>>;
  setPageSize: (n: number) => void;
}) {
  const startRow = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const endRow = Math.min(totalCount, page * pageSize);

  return (
    <SurfaceCard className="overflow-hidden">
      <div className="overflow-x-auto">{children}</div>
      <div className="px-5 py-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
        <div className="flex items-center gap-2">
          <span>
            Showing <strong>{startRow}</strong>–<strong>{endRow}</strong> of{" "}
            <strong>{totalCount.toLocaleString()}</strong>
          </span>
          <select
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
            className="px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold"
          >
            {[15, 20, 50, 100].map((n) => (
              <option key={n} value={n}>
                {n} / page
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage(1)}
            className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"
          >
            <ChevronsLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="px-3 font-semibold text-slate-700">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage(totalPages)}
            className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"
          >
            <ChevronsRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </SurfaceCard>
  );
}
