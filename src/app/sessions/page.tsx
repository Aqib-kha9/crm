"use client";

import React, { useEffect, useState, useCallback } from "react";
import {
  ShieldCheck,
  ShieldAlert,
  UserCheck,
  UserX,
  LogOut,
  Clock,
  Smartphone,
  Search,
  Download,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Users,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Calendar,
  Wifi,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { Modal } from "@/components/Modal";
import { AvatarInitials, EmptyState, SurfaceCard } from "@/components/UiPrimitives";
import { useAuth } from "@/components/AuthProvider";
import { api, formatDateTime, exportToCsv } from "@/lib/client-api";

interface EmployeeMini {
  _id: string;
  name: string;
  employeeCode: string;
  email?: string;
  phone?: string;
  department?: string;
  designation?: string;
  shiftStart?: string;
  shiftEnd?: string;
}

interface SessionRow {
  _id: string;
  employeeId?: EmployeeMini;
  platform: string;
  deviceInfo: string;
  ipAddress: string;
  status: string;
  requestedAt: string;
  approvedAt?: string | null;
  approvedBy?: { name: string; employeeCode: string } | null;
  rejectedAt?: string | null;
  rejectedBy?: { name: string; employeeCode: string } | null;
  rejectionReason?: string;
  loggedOutAt?: string | null;
  loggedOutBy?: { name: string; employeeCode: string } | null;
  logoutReason?: string;
  lastActiveAt?: string | null;
  durationSeconds: number;
}

interface EmployeeSummaryRow {
  employeeId: string;
  name: string;
  employeeCode: string;
  phone: string;
  department: string;
  designation: string;
  totalRequests: number;
  approvedLogins: number;
  activeNow: number;
  rejectedCount: number;
  forceLogoutCount: number;
  totalDurationSeconds: number;
  avgDurationSeconds: number;
  firstLoginAt?: string | null;
  lastLogoutAt?: string | null;
  lastRequestedAt?: string | null;
}

interface SessionsResponse {
  pendingRequests: SessionRow[];
  activeSessions: SessionRow[];
  sessions: SessionRow[];
  employees: Array<{ _id: string; name: string; employeeCode: string }>;
  employeeSummary: EmployeeSummaryRow[];
  totalCount: number;
  page: number;
  limit: number;
  totalPages: number;
  summaryStats: {
    pendingCount: number;
    activeCount: number;
    todayLoginsCount: number;
    totalDurationSeconds: number;
    avgDurationSeconds: number;
    forceLoggedOutCount: number;
    rejectedCount: number;
  };
}

function formatDuration(totalSeconds: number) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}h ${m}m ${rem}s`;
  if (m > 0) return `${m}m ${rem}s`;
  return `${rem}s`;
}

function liveDurationSeconds(s: SessionRow, nowMs: number) {
  if (s.status === "active" && s.approvedAt) {
    return Math.max(
      0,
      Math.round((nowMs - new Date(s.approvedAt).getTime()) / 1000)
    );
  }
  return s.durationSeconds || 0;
}

function timeAgo(iso?: string | null, nowMs?: number) {
  if (!iso) return "—";
  const diff = Math.max(0, Math.floor(((nowMs || Date.now()) - new Date(iso).getTime()) / 1000));
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

const SESSION_LABEL: Record<string, string> = {
  pending: "Pending Approval",
  active: "Online (Active)",
  rejected: "Rejected",
  logged_out: "Logged Out",
  force_logged_out: "Admin Logged Out",
  expired: "Cancelled / Expired",
};

export default function SessionsPage() {
  const { user, loading: authLoading } = useAuth();
  const isAdmin = user?.role === "admin";

  const [data, setData] = useState<SessionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(Date.now());
  const [autoPoll, setAutoPoll] = useState(true);

  // Filters & Report Tabs
  const [reportTab, setReportTab] = useState<"logs" | "summary">("logs");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [employeeFilter, setEmployeeFilter] = useState("all");
  const [datePreset, setDatePreset] = useState("today");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);

  // Modal for Reject / Force Logout reason
  const [actionTarget, setActionTarget] = useState<{
    session: SessionRow;
    action: "reject" | "force_logout";
  } | null>(null);
  const [actionReason, setActionReason] = useState("");
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: "ok" | "err"; text: string } | null>(
    null
  );

  const loadSessions = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const sp = new URLSearchParams({
          page: String(page),
          limit: String(limit),
        });
        if (statusFilter !== "all") sp.set("status", statusFilter);
        if (employeeFilter !== "all") sp.set("employeeId", employeeFilter);
        if (search.trim()) sp.set("search", search.trim());
        if (datePreset !== "custom" && datePreset !== "all") {
          sp.set("datePreset", datePreset);
        } else if (datePreset === "custom") {
          if (fromDate) sp.set("fromDate", fromDate);
          if (toDate) sp.set("toDate", toDate);
        }

        const res = await api.get<SessionsResponse>(
          `/api/sessions?${sp.toString()}`
        );
        setData(res);
      } catch (err) {
        if (!silent) {
          setBanner({
            type: "err",
            text: err instanceof Error ? err.message : "Failed to load sessions",
          });
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [page, limit, statusFilter, employeeFilter, search, datePreset, fromDate, toDate]
  );

  useEffect(() => {
    if (!authLoading && isAdmin) {
      loadSessions(false);
    }
  }, [authLoading, isAdmin, loadSessions]);

  // Live 1s clock tick for active durations + 6s auto-refresh poll
  useEffect(() => {
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  useEffect(() => {
    if (!isAdmin || !autoPoll) return;
    const poller = setInterval(() => {
      loadSessions(true);
    }, 6000);
    return () => clearInterval(poller);
  }, [isAdmin, autoPoll, loadSessions]);

  const handleQuickApprove = async (s: SessionRow) => {
    setActionBusyId(s._id);
    setBanner(null);
    try {
      await api.patch(`/api/sessions/${s._id}`, { action: "approve" });
      setBanner({
        type: "ok",
        text: `Approved mobile login for ${s.employeeId?.name || "employee"}.`,
      });
      await loadSessions(true);
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Approval failed",
      });
    } finally {
      setActionBusyId(null);
    }
  };

  const handleConfirmReasonAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actionTarget) return;
    setActionBusyId(actionTarget.session._id);
    setBanner(null);
    try {
      await api.patch(`/api/sessions/${actionTarget.session._id}`, {
        action: actionTarget.action,
        reason: actionReason.trim() || undefined,
      });
      setBanner({
        type: "ok",
        text:
          actionTarget.action === "reject"
            ? `Rejected login request for ${actionTarget.session.employeeId?.name}.`
            : `Remotely logged out ${actionTarget.session.employeeId?.name}.`,
      });
      setActionTarget(null);
      setActionReason("");
      await loadSessions(true);
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Action failed",
      });
    } finally {
      setActionBusyId(null);
    }
  };

  const handleForceLogoutAll = async () => {
    if (
      !confirm(
        "Forcefully logout ALL currently active employees from the mobile app? They will need Admin approval to log in again."
      )
    ) {
      return;
    }
    try {
      const res = await api.post<{ terminatedCount: number }>("/api/sessions", {
        action: "force_logout_all",
        reason: "Bulk remote logout by administrator",
      });
      setBanner({
        type: "ok",
        text: `Remotely logged out ${res.terminatedCount} active session(s).`,
      });
      await loadSessions(true);
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Bulk logout failed",
      });
    }
  };

  const handleApproveAll = async () => {
    if (!confirm("Approve all pending employee login requests?")) return;
    try {
      const res = await api.post<{ approvedCount: number }>("/api/sessions", {
        action: "approve_all_pending",
      });
      setBanner({
        type: "ok",
        text: `Approved ${res.approvedCount} pending login request(s).`,
      });
      await loadSessions(true);
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Approve all failed",
      });
    }
  };

  const handleExportDetailedCsv = async () => {
    try {
      const sp = new URLSearchParams({ exportAll: "true" });
      if (statusFilter !== "all") sp.set("status", statusFilter);
      if (employeeFilter !== "all") sp.set("employeeId", employeeFilter);
      if (search.trim()) sp.set("search", search.trim());
      if (datePreset !== "custom" && datePreset !== "all") {
        sp.set("datePreset", datePreset);
      } else if (datePreset === "custom") {
        if (fromDate) sp.set("fromDate", fromDate);
        if (toDate) sp.set("toDate", toDate);
      }

      const res = await api.get<SessionsResponse>(`/api/sessions?${sp.toString()}`);
      if (!res.sessions.length) return;

      exportToCsv(
        `employee_login_sessions_${datePreset}.csv`,
        res.sessions.map((s) => ({
          Employee: s.employeeId?.name || "",
          Code: s.employeeId?.employeeCode || "",
          Phone: s.employeeId?.phone || "",
          Department: s.employeeId?.department || "",
          Platform: s.platform,
          Device: s.deviceInfo,
          IPAddress: s.ipAddress,
          Status: SESSION_LABEL[s.status] || s.status,
          RequestedAt: formatDateTime(s.requestedAt),
          ApprovedLoginTime: s.approvedAt ? formatDateTime(s.approvedAt) : "",
          ApprovedBy: s.approvedBy?.name || "",
          LogoutOrEndTime: s.loggedOutAt
            ? formatDateTime(s.loggedOutAt)
            : s.rejectedAt
              ? formatDateTime(s.rejectedAt)
              : "",
          EndedBy:
            s.loggedOutBy?.name ||
            s.rejectedBy?.name ||
            (s.status === "logged_out" ? "Employee Self" : ""),
          Reason: s.logoutReason || s.rejectionReason || "",
          Duration: formatDuration(liveDurationSeconds(s, Date.now())),
          DurationSeconds: liveDurationSeconds(s, Date.now()),
        }))
      );
    } catch {
      // ignore
    }
  };

  const handleExportSummaryCsv = () => {
    if (!data?.employeeSummary.length) return;
    exportToCsv(
      `employee_login_duration_summary_${datePreset}.csv`,
      data.employeeSummary.map((r) => ({
        Employee: r.name,
        Code: r.employeeCode,
        Phone: r.phone,
        Department: r.department,
        TotalRequests: r.totalRequests,
        ApprovedLogins: r.approvedLogins,
        ActiveNow: r.activeNow,
        ForceLogouts: r.forceLogoutCount,
        Rejected: r.rejectedCount,
        FirstLogin: r.firstLoginAt ? formatDateTime(r.firstLoginAt) : "",
        LastLogout: r.lastLogoutAt ? formatDateTime(r.lastLogoutAt) : "",
        AverageDuration: formatDuration(r.avgDurationSeconds),
        TotalLoggedInTime: formatDuration(r.totalDurationSeconds),
        TotalSeconds: r.totalDurationSeconds,
      }))
    );
  };

  if (!authLoading && !isAdmin) {
    return (
      <AppShell title="Login Approvals & Sessions" subtitle="Admin access required">
        <SurfaceCard className="p-10 text-center">
          <p className="text-sm font-semibold text-slate-700">
            Only administrators can approve employee logins and manage active sessions.
          </p>
        </SurfaceCard>
      </AppShell>
    );
  }

  const pending = data?.pendingRequests || [];
  const active = data?.activeSessions || [];
  const stats = data?.summaryStats;
  const totalCount = data?.totalCount || 0;
  const totalPages = data?.totalPages || 1;
  const startRow = totalCount === 0 ? 0 : (page - 1) * limit + 1;
  const endRow = Math.min(totalCount, page * limit);

  return (
    <AppShell
      title="Login Approvals & Session Control"
      subtitle="Approve every mobile employee login, monitor live connected staff, remotely logout devices, and audit exact login durations"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAutoPoll((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold shadow-2xs cursor-pointer transition ${
              autoPoll
                ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                : "bg-white text-slate-600"
            }`}
          >
            <Wifi className="w-3.5 h-3.5" />
            {autoPoll ? "Live Auto-Refresh ON" : "Auto-Refresh Paused"}
          </button>
          <button
            type="button"
            onClick={() => loadSessions(false)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white hover:bg-[#EEF2FF] text-[#4C5CE5] text-xs font-semibold shadow-2xs cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={
              reportTab === "summary"
                ? handleExportSummaryCsv
                : handleExportDetailedCsv
            }
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#4C5CE5] hover:bg-[#3d4cd4] text-white text-xs font-semibold shadow-sm cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            {reportTab === "summary" ? "Export Summary CSV" : "Export Logs CSV"}
          </button>
        </div>
      }
    >
      {/* Top KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <div
          className={`p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)] border ${
            pending.length > 0
              ? "border-amber-400 ring-2 ring-amber-400/20"
              : "border-white"
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Pending Approvals</span>
            <ShieldAlert
              className={`w-4 h-4 ${
                pending.length > 0 ? "text-amber-600 animate-pulse" : "text-slate-400"
              }`}
            />
          </div>
          <p className="text-2xl font-bold text-[#141b2d] mt-1.5 tabular-nums">
            {pending.length}
          </p>
          <p className="text-[11px] text-amber-700 font-semibold mt-0.5">
            {pending.length > 0
              ? "Action required below"
              : "No waiting login requests"}
          </p>
        </div>

        <div className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)] border border-white">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Active Online Now</span>
            <UserCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold text-emerald-700 mt-1.5 tabular-nums">
            {active.length}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Can be logged out remotely anytime
          </p>
        </div>

        <div className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)] border border-white">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Today&apos;s Logins</span>
            <ShieldCheck className="w-4 h-4 text-[#4C5CE5]" />
          </div>
          <p className="text-2xl font-bold text-[#141b2d] mt-1.5 tabular-nums">
            {stats?.todayLoginsCount ?? 0}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Force logouts: {stats?.forceLoggedOutCount ?? 0} • Rejected:{" "}
            {stats?.rejectedCount ?? 0}
          </p>
        </div>

        <div className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)] border border-white">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Total Session Time</span>
            <Clock className="w-4 h-4 text-violet-600" />
          </div>
          <p className="text-2xl font-bold text-[#141b2d] mt-1.5 tabular-nums">
            {formatDuration(stats?.totalDurationSeconds ?? 0)}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Avg per session: {formatDuration(stats?.avgDurationSeconds ?? 0)}
          </p>
        </div>
      </div>

      {banner && (
        <div
          className={`mb-5 px-4 py-3 rounded-2xl border flex items-center justify-between gap-3 text-xs font-semibold ${
            banner.type === "ok"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-700"
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="opacity-60 hover:opacity-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Spotlight 1: Pending Login Approval Requests */}
      <SurfaceCard className="p-6 mb-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center">
              <ShieldAlert className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#141b2d]">
                Pending Mobile Login Requests ({pending.length})
              </h2>
              <p className="text-xs text-slate-500">
                Verify employee identity, shift & device before granting mobile CRM access
              </p>
            </div>
          </div>

          {pending.length > 1 && (
            <button
              type="button"
              onClick={handleApproveAll}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
            >
              Approve All ({pending.length})
            </button>
          )}
        </div>

        {pending.length === 0 ? (
          <div className="py-6 text-center rounded-2xl bg-slate-50/70 border border-slate-200/60 text-xs text-slate-500">
            No employees are waiting for login approval right now.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {pending.map((s) => {
              const emp = s.employeeId;
              return (
                <div
                  key={s._id}
                  className="p-4 rounded-2xl bg-amber-50/60 border border-amber-200 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <AvatarInitials name={emp?.name || "Emp"} size="md" />
                      <div>
                        <p className="text-sm font-bold text-slate-900">
                          {emp?.name || "Employee"}{" "}
                          <span className="text-xs font-mono text-[#4C5CE5]">
                            ({emp?.employeeCode})
                          </span>
                        </p>
                        <p className="text-xs text-slate-600">
                          {emp?.designation || "Telecaller"} •{" "}
                          {emp?.department || "Sales"} • Shift{" "}
                          {emp?.shiftStart || "09:30"}–{emp?.shiftEnd || "18:30"}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {emp?.email} • {emp?.phone}
                        </p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold whitespace-nowrap">
                      {timeAgo(s.requestedAt, nowMs)}
                    </span>
                  </div>

                  <div className="px-3 py-2 rounded-xl bg-white/90 border border-amber-100 text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5 text-slate-400" />
                      <strong>Device:</strong> {s.deviceInfo}
                    </span>
                    {s.ipAddress && (
                      <span className="font-mono text-slate-400">
                        IP: {s.ipAddress}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={actionBusyId === s._id}
                      onClick={() => {
                        setActionReason("");
                        setActionTarget({ session: s, action: "reject" });
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-bold cursor-pointer"
                    >
                      <XCircle className="w-4 h-4" />
                      Reject
                    </button>
                    <button
                      type="button"
                      disabled={actionBusyId === s._id}
                      onClick={() => handleQuickApprove(s)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {actionBusyId === s._id ? "Approving..." : "Approve Login"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SurfaceCard>

      {/* Spotlight 2: Currently Online / Active Sessions (Remote Logout Control) */}
      <SurfaceCard className="p-6 mb-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
              <UserCheck className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#141b2d]">
                Currently Logged-In Employees ({active.length})
              </h2>
              <p className="text-xs text-slate-500">
                Real-time active mobile sessions • Remote Logout cuts off access within seconds
              </p>
            </div>
          </div>

          {active.length > 0 && (
            <button
              type="button"
              onClick={handleForceLogoutAll}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Force Logout All ({active.length})
            </button>
          )}
        </div>

        {active.length === 0 ? (
          <div className="py-6 text-center rounded-2xl bg-slate-50/70 border border-slate-200/60 text-xs text-slate-500">
            No active employee mobile sessions right now.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {active.map((s) => {
              const emp = s.employeeId;
              const sec = liveDurationSeconds(s, nowMs);
              return (
                <div
                  key={s._id}
                  className="p-4 rounded-2xl bg-emerald-50/40 border border-emerald-200/80 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <AvatarInitials name={emp?.name || "Emp"} size="sm" />
                      <div>
                        <p className="text-xs font-bold text-slate-900">
                          {emp?.name}{" "}
                          <span className="font-mono text-[#4C5CE5]">
                            ({emp?.employeeCode})
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Logged in: {formatDateTime(s.approvedAt || s.requestedAt)}
                        </p>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse" />
                      Online
                    </span>
                  </div>

                  <div className="text-[11px] text-slate-600 space-y-1 bg-white/90 rounded-xl p-2.5 border border-emerald-100">
                    <div className="flex justify-between">
                      <span>Running Duration:</span>
                      <strong className="text-emerald-700 tabular-nums">
                        {formatDuration(sec)}
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span>Last Seen:</span>
                      <span>{timeAgo(s.lastActiveAt, nowMs)}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span>Device:</span>
                      <span className="truncate font-medium">{s.deviceInfo}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setActionReason("");
                      setActionTarget({ session: s, action: "force_logout" });
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer transition"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Logout Employee Now
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </SurfaceCard>

      {/* Session Audit Log & Employee Hours Report */}
      <SurfaceCard className="overflow-hidden">
        <div className="p-5 border-b border-slate-100 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex p-1 rounded-xl bg-slate-100 gap-1">
              <button
                type="button"
                onClick={() => setReportTab("logs")}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition ${
                  reportTab === "logs"
                    ? "bg-[#4C5CE5] text-white shadow-2xs"
                    : "text-slate-600 hover:bg-white"
                }`}
              >
                Detailed Login / Logout Logs ({totalCount})
              </button>
              <button
                type="button"
                onClick={() => setReportTab("summary")}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition ${
                  reportTab === "summary"
                    ? "bg-[#4C5CE5] text-white shadow-2xs"
                    : "text-slate-600 hover:bg-white"
                }`}
              >
                Employee Hours Report ({data?.employeeSummary.length || 0})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search employee, device, IP..."
                  className="pl-8 pr-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs w-52"
                />
              </div>

              <select
                value={employeeFilter}
                onChange={(e) => {
                  setEmployeeFilter(e.target.value);
                  setPage(1);
                }}
                className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700"
              >
                <option value="all">All Employees</option>
                {(data?.employees || []).map((e) => (
                  <option key={e._id} value={e._id}>
                    {e.name} ({e.employeeCode})
                  </option>
                ))}
              </select>

              {reportTab === "logs" && (
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setPage(1);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700"
                >
                  <option value="all">All Status</option>
                  <option value="pending">Pending</option>
                  <option value="active">Active (Online)</option>
                  <option value="logged_out">Logged Out</option>
                  <option value="force_logged_out">Admin Logged Out</option>
                  <option value="rejected">Rejected</option>
                  <option value="expired">Cancelled / Expired</option>
                </select>
              )}

              <div className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                <select
                  value={datePreset}
                  onChange={(e) => {
                    setDatePreset(e.target.value);
                    setPage(1);
                  }}
                  className="bg-transparent font-semibold text-slate-700 focus:outline-none"
                >
                  <option value="today">Today</option>
                  <option value="yesterday">Yesterday</option>
                  <option value="7d">Last 7 Days</option>
                  <option value="30d">Last 30 Days</option>
                  <option value="month">This Month</option>
                  <option value="all">All Time</option>
                  <option value="custom">Custom Range</option>
                </select>
              </div>
            </div>
          </div>

          {datePreset === "custom" && (
            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
              <span className="font-semibold text-slate-500">From:</span>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setPage(1);
                }}
                className="px-3 py-1 rounded-xl bg-slate-50 border border-slate-200"
              />
              <span className="font-semibold text-slate-500">To:</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value);
                  setPage(1);
                }}
                className="px-3 py-1 rounded-xl bg-slate-50 border border-slate-200"
              />
            </div>
          )}
        </div>

        {reportTab === "logs" ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-5">Employee</th>
                    <th className="py-3 px-4">Requested At</th>
                    <th className="py-3 px-4">Approved / Login Time</th>
                    <th className="py-3 px-4">Logout / End Time</th>
                    <th className="py-3 px-4">Duration</th>
                    <th className="py-3 px-4">Device & IP</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {loading && !data ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-slate-400">
                        Loading session audit log...
                      </td>
                    </tr>
                  ) : (data?.sessions || []).length === 0 ? (
                    <tr>
                      <td colSpan={8}>
                        <EmptyState
                          icon={Users}
                          title="No session records found"
                          description="Adjust date range or status filters to inspect employee login history."
                        />
                      </td>
                    </tr>
                  ) : (
                    (data?.sessions || []).map((s) => {
                      const durSec = liveDurationSeconds(s, nowMs);
                      return (
                        <tr key={s._id} className="hover:bg-slate-50/70">
                          <td className="py-3.5 px-5">
                            <p className="font-bold text-slate-900">
                              {s.employeeId?.name || "Employee"}
                            </p>
                            <p className="text-[11px] text-slate-400 font-mono">
                              {s.employeeId?.employeeCode} • {s.employeeId?.phone}
                            </p>
                          </td>
                          <td className="py-3.5 px-4 text-slate-600">
                            {formatDateTime(s.requestedAt)}
                          </td>
                          <td className="py-3.5 px-4">
                            {s.approvedAt ? (
                              <>
                                <p className="font-semibold text-emerald-700">
                                  {formatDateTime(s.approvedAt)}
                                </p>
                                {s.approvedBy?.name && (
                                  <p className="text-[10px] text-slate-400">
                                    By {s.approvedBy.name}
                                  </p>
                                )}
                              </>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4">
                            {s.loggedOutAt ? (
                              <>
                                <p className="font-semibold text-slate-800">
                                  {formatDateTime(s.loggedOutAt)}
                                </p>
                                <p className="text-[10px] text-slate-400">
                                  {s.loggedOutBy?.name
                                    ? `By ${s.loggedOutBy.name}`
                                    : s.logoutReason || "Self logout"}
                                </p>
                              </>
                            ) : s.rejectedAt ? (
                              <>
                                <p className="font-semibold text-rose-700">
                                  {formatDateTime(s.rejectedAt)}
                                </p>
                                <p className="text-[10px] text-rose-500">
                                  {s.rejectionReason || "Rejected"}
                                </p>
                              </>
                            ) : s.status === "active" ? (
                              <span className="text-emerald-600 font-semibold">
                                Currently Online
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 font-bold tabular-nums text-slate-900">
                            {s.approvedAt || durSec > 0
                              ? formatDuration(durSec)
                              : "—"}
                          </td>
                          <td className="py-3.5 px-4 text-[11px] text-slate-500">
                            <p className="font-medium text-slate-700 truncate max-w-44">
                              {s.deviceInfo}
                            </p>
                            {s.ipAddress && (
                              <p className="font-mono text-slate-400">{s.ipAddress}</p>
                            )}
                          </td>
                          <td className="py-3.5 px-4">
                            <StatusBadge status={s.status} />
                          </td>
                          <td className="py-3.5 px-5 text-right">
                            {s.status === "pending" && (
                              <div className="inline-flex gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleQuickApprove(s)}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold cursor-pointer"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActionReason("");
                                    setActionTarget({
                                      session: s,
                                      action: "reject",
                                    });
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-600 text-[11px] font-bold cursor-pointer"
                                >
                                  Reject
                                </button>
                              </div>
                            )}
                            {s.status === "active" && (
                              <button
                                type="button"
                                onClick={() => {
                                  setActionReason("");
                                  setActionTarget({
                                    session: s,
                                    action: "force_logout",
                                  });
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 text-[11px] font-bold cursor-pointer"
                              >
                                <LogOut className="w-3 h-3" />
                                Logout
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div className="px-5 py-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <span>
                  Showing <strong>{startRow}</strong>–<strong>{endRow}</strong> of{" "}
                  <strong>{totalCount.toLocaleString()}</strong>
                </span>
                <select
                  value={limit}
                  onChange={(e) => {
                    setLimit(Number(e.target.value));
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
          </>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-5">Employee</th>
                  <th className="py-3 px-4">Approved Logins</th>
                  <th className="py-3 px-4">Active Now</th>
                  <th className="py-3 px-4">Admin Force Logouts</th>
                  <th className="py-3 px-4">Rejected</th>
                  <th className="py-3 px-4">First Login</th>
                  <th className="py-3 px-4">Last Logout</th>
                  <th className="py-3 px-4">Avg Session</th>
                  <th className="py-3 px-5">Total Logged-In Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {(data?.employeeSummary || []).length === 0 ? (
                  <tr>
                    <td colSpan={9}>
                      <EmptyState
                        icon={Clock}
                        title="No employee session hours in range"
                        description="Session duration totals will appear here once employees log in."
                      />
                    </td>
                  </tr>
                ) : (
                  (data?.employeeSummary || []).map((row) => (
                    <tr key={row.employeeId} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-5">
                        <p className="font-bold text-slate-900">{row.name}</p>
                        <p className="text-[11px] text-slate-400 font-mono">
                          {row.employeeCode} • {row.department}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 font-bold tabular-nums">
                        {row.approvedLogins}
                      </td>
                      <td className="py-3.5 px-4">
                        {row.activeNow > 0 ? (
                          <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[11px]">
                            Online ({row.activeNow})
                          </span>
                        ) : (
                          <span className="text-slate-400">Offline</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-amber-700 font-semibold tabular-nums">
                        {row.forceLogoutCount}
                      </td>
                      <td className="py-3.5 px-4 text-rose-600 font-semibold tabular-nums">
                        {row.rejectedCount}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600">
                        {row.firstLoginAt ? formatDateTime(row.firstLoginAt) : "—"}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600">
                        {row.lastLogoutAt ? formatDateTime(row.lastLogoutAt) : "—"}
                      </td>
                      <td className="py-3.5 px-4 tabular-nums text-slate-700 font-semibold">
                        {formatDuration(row.avgDurationSeconds)}
                      </td>
                      <td className="py-3.5 px-5 font-bold tabular-nums text-[#4C5CE5]">
                        {formatDuration(row.totalDurationSeconds)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </SurfaceCard>

      {/* Reject / Force Logout Reason Modal */}
      <Modal
        open={Boolean(actionTarget)}
        onClose={() => setActionTarget(null)}
        title={
          actionTarget?.action === "reject"
            ? `Reject Login Request — ${actionTarget.session.employeeId?.name}`
            : `Force Logout — ${actionTarget?.session.employeeId?.name}`
        }
      >
        <form onSubmit={handleConfirmReasonAction} className="space-y-4">
          <p className="text-xs text-slate-600">
            {actionTarget?.action === "reject"
              ? "This will immediately block the employee's pending login attempt."
              : "This will immediately terminate the employee's active mobile session and require Admin approval to sign back in."}
          </p>
          <div>
            <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1.5">
              Reason (Optional)
            </label>
            <input
              value={actionReason}
              onChange={(e) => setActionReason(e.target.value)}
              placeholder={
                actionTarget?.action === "reject"
                  ? "e.g. Shift not started / Unrecognized device"
                  : "e.g. Shift ended / Admin terminated session"
              }
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setActionTarget(null)}
              className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={Boolean(actionBusyId)}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
            >
              {actionTarget?.action === "reject" ? (
                <>
                  <UserX className="w-3.5 h-3.5" />
                  Confirm Reject
                </>
              ) : (
                <>
                  <LogOut className="w-3.5 h-3.5" />
                  Confirm Remote Logout
                </>
              )}
            </button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
