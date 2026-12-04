"use client";

import React, { useEffect, useState, useCallback, useMemo } from "react";
import Link from "next/link";
import {
  ArrowRightLeft,
  ArrowRight,
  Search,
  CheckSquare,
  Square,
  Download,
  SlidersHorizontal,
  PhoneOff,
  CheckCircle2,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Users,
  Calendar,
  RefreshCw,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { EmptyState, SurfaceCard } from "@/components/UiPrimitives";
import { useAuth } from "@/components/AuthProvider";
import { api, formatDateTime, exportToCsv } from "@/lib/client-api";

const ALL_STATUSES = [
  "New",
  "Received",
  "Not Received",
  "Busy",
  "Switched Off",
  "Call Back",
  "Interested",
  "Not Interested",
  "File Logged In",
  "Disbursed",
  "Other",
] as const;

const NOT_TAKING_STATUSES = ["Not Received", "Busy", "Switched Off"];

const STATUS_PRESETS: {
  id: string;
  label: string;
  statuses: string[];
  accent: string;
}[] = [
  {
    id: "not_taking",
    label: "Not Taking Calls",
    statuses: ["Not Received", "Busy", "Switched Off"],
    accent: "bg-amber-50 border-amber-300 text-amber-800",
  },
  {
    id: "untouched",
    label: "Untouched (New)",
    statuses: ["New"],
    accent: "bg-indigo-50 border-indigo-300 text-indigo-800",
  },
  {
    id: "callback",
    label: "Call Back",
    statuses: ["Call Back"],
    accent: "bg-sky-50 border-sky-300 text-sky-800",
  },
  {
    id: "interested",
    label: "Interested",
    statuses: ["Interested"],
    accent: "bg-emerald-50 border-emerald-300 text-emerald-800",
  },
  {
    id: "not_interested",
    label: "Not Interested",
    statuses: ["Not Interested"],
    accent: "bg-rose-50 border-rose-300 text-rose-800",
  },
  {
    id: "all",
    label: "All Statuses",
    statuses: [],
    accent: "bg-slate-100 border-slate-300 text-slate-800",
  },
];

const REASON_PRESETS = [
  "Not-taking calls transfer",
  "Workload balancing",
  "Employee leave coverage",
  "Pool allocation",
];

interface EmployeeOption {
  _id: string;
  name: string;
  employeeCode: string;
  isActive: boolean;
}

interface CandidateMini {
  _id: string;
  name: string;
  phone: string;
  city?: string;
  status: string;
}

interface SourceBreakdown {
  totalSourceLeads: number;
  notTakingCount: number;
  matchedCount: number;
  statusCounts: Record<string, number>;
}

interface TransferRow {
  _id: string;
  candidateId?: { _id: string; name: string; phone: string; status: string };
  fromEmployeeId?: { _id: string; name: string; employeeCode: string } | null;
  toEmployeeId?: { _id: string; name: string; employeeCode: string } | null;
  transferredBy?: { _id: string; name: string; employeeCode: string };
  reason: string;
  transferType: string;
  previousStatus?: string;
  transferredAt: string;
}

type TransferMode = "filter" | "manual";
type SortOrder = "oldest" | "newest" | "random" | "least_calls" | "most_calls";
type CallFilter = "any" | "untouched" | "attempted_1_plus" | "attempted_3_plus";

export default function TransfersPage() {
  const { user, loading: authLoading } = useAuth();
  const isAdmin = user?.role === "admin";

  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [empCountMap, setEmpCountMap] = useState<Record<string, number>>({});
  const [unassignedCount, setUnassignedCount] = useState(0);

  // Form controls
  const [mode, setMode] = useState<TransferMode>("filter");
  const [sourceEmp, setSourceEmp] = useState("unassigned");
  const [targetEmp, setTargetEmp] = useState("");
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>(NOT_TAKING_STATUSES);
  const [callFilter, setCallFilter] = useState<CallFilter>("any");
  const [filterSearch, setFilterSearch] = useState("");
  const [countMode, setCountMode] = useState<"all" | "custom">("all");
  const [customCount, setCustomCount] = useState("100");
  const [sortOrder, setSortOrder] = useState<SortOrder>("oldest");

  const [breakdown, setBreakdown] = useState<SourceBreakdown>({
    totalSourceLeads: 0,
    notTakingCount: 0,
    matchedCount: 0,
    statusCounts: {},
  });

  // Manual mode list
  const [manualLeads, setManualLeads] = useState<CandidateMini[]>([]);
  const [manualSearch, setManualSearch] = useState("");
  const [manualStatus, setManualStatus] = useState("all");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [reason, setReason] = useState("Not-taking calls transfer");
  const [submitting, setSubmitting] = useState(false);
  const [banner, setBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Audit Log state
  const [transfers, setTransfers] = useState<TransferRow[]>([]);
  const [logLoading, setLogLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [totalCount, setTotalCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [logSearch, setLogSearch] = useState("");
  const [logEmployeeFilter, setLogEmployeeFilter] = useState("all");
  const [logTypeFilter, setLogTypeFilter] = useState("all");
  const [logDatePreset, setLogDatePreset] = useState("all");

  const loadEmployees = useCallback(async () => {
    try {
      const res = await api.get<{ employees: EmployeeOption[] }>(
        "/api/employees?role=employee&activeOnly=true"
      );
      setEmployees(res.employees || []);
      if (res.employees && res.employees.length > 0) {
        setTargetEmp((prev) => prev || res.employees[0]._id);
      }
    } catch {
      // ignore
    }
  }, []);

  const loadBreakdown = useCallback(async () => {
    try {
      const sp = new URLSearchParams({
        mode: "breakdown",
        sourceEmployeeId: sourceEmp,
        callFilter,
      });
      if (selectedStatuses.length > 0) {
        sp.set("statuses", selectedStatuses.join(","));
      }
      if (filterSearch.trim()) {
        sp.set("search", filterSearch.trim());
      }
      const res = await api.get<SourceBreakdown>(`/api/transfers?${sp.toString()}`);
      setBreakdown(res);
    } catch {
      // ignore
    }
  }, [sourceEmp, selectedStatuses, callFilter, filterSearch]);

  const loadManualLeads = useCallback(async () => {
    if (mode !== "manual") return;
    try {
      const sp = new URLSearchParams({
        assignedTo: sourceEmp,
        limit: "250",
      });
      if (manualStatus !== "all") sp.set("status", manualStatus);
      if (manualSearch.trim()) sp.set("search", manualSearch.trim());
      const res = await api.get<{ candidates: CandidateMini[] }>(
        `/api/candidates?${sp.toString()}`
      );
      setManualLeads(res.candidates || []);
    } catch {
      // ignore
    }
  }, [mode, sourceEmp, manualStatus, manualSearch]);

  const loadTransfersLog = useCallback(async () => {
    setLogLoading(true);
    try {
      const sp = new URLSearchParams({
        page: String(page),
        limit: String(limit),
      });
      if (logEmployeeFilter !== "all") sp.set("employeeId", logEmployeeFilter);
      if (logTypeFilter !== "all") sp.set("transferType", logTypeFilter);
      if (logDatePreset !== "all") sp.set("datePreset", logDatePreset);
      if (logSearch.trim()) sp.set("search", logSearch.trim());

      const res = await api.get<{
        transfers: TransferRow[];
        employeeCounts: { _id: string; count: number }[];
        unassignedCount: number;
        totalCount: number;
        totalPages: number;
      }>(`/api/transfers?${sp.toString()}`);

      setTransfers(res.transfers || []);
      setTotalCount(res.totalCount || 0);
      setTotalPages(res.totalPages || 1);
      setUnassignedCount(res.unassignedCount || 0);

      const map: Record<string, number> = {};
      for (const c of res.employeeCounts || []) {
        map[String(c._id)] = c.count;
      }
      setEmpCountMap(map);
    } catch {
      // ignore
    } finally {
      setLogLoading(false);
    }
  }, [page, limit, logEmployeeFilter, logTypeFilter, logDatePreset, logSearch]);

  useEffect(() => {
    if (!authLoading && isAdmin) {
      loadEmployees();
    }
  }, [authLoading, isAdmin, loadEmployees]);

  useEffect(() => {
    if (!authLoading && isAdmin) {
      loadBreakdown();
    }
  }, [authLoading, isAdmin, loadBreakdown]);

  useEffect(() => {
    if (!authLoading && isAdmin && mode === "manual") {
      loadManualLeads();
    }
  }, [authLoading, isAdmin, mode, loadManualLeads]);

  useEffect(() => {
    if (!authLoading && isAdmin) {
      loadTransfersLog();
    }
  }, [authLoading, isAdmin, loadTransfersLog]);

  useEffect(() => {
    setSelectedIds([]);
  }, [sourceEmp]);

  const toggleStatus = (st: string) => {
    setSelectedStatuses((prev) =>
      prev.includes(st) ? prev.filter((x) => x !== st) : [...prev, st]
    );
  };

  const sourceName = useMemo(() => {
    if (sourceEmp === "unassigned") return "Unassigned Pool";
    return employees.find((e) => e._id === sourceEmp)?.name || "Employee";
  }, [sourceEmp, employees]);

  const targetName = useMemo(() => {
    if (!targetEmp || targetEmp === "unassigned") return "Unassigned Pool";
    return employees.find((e) => e._id === targetEmp)?.name || "Employee";
  }, [targetEmp, employees]);

  const plannedCount = useMemo(() => {
    if (mode === "manual") return selectedIds.length;
    if (countMode === "all") return breakdown.matchedCount;
    return Math.min(breakdown.matchedCount, Math.max(0, Number(customCount || 0)));
  }, [mode, selectedIds.length, countMode, breakdown.matchedCount, customCount]);

  const executeTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);

    if (!targetEmp) {
      setBanner({ type: "err", text: "Please select a destination." });
      return;
    }
    if (sourceEmp === targetEmp) {
      setBanner({ type: "err", text: "Source and destination cannot be the same." });
      return;
    }
    if (plannedCount === 0) {
      setBanner({
        type: "err",
        text: "0 leads matched or selected. Adjust filters or selection.",
      });
      return;
    }
    if (!reason.trim() || reason.trim().length < 2) {
      setBanner({ type: "err", text: "Please provide a transfer reason." });
      return;
    }

    setSubmitting(true);
    try {
      const payload =
        mode === "manual"
          ? {
              mode: "ids",
              candidateIds: selectedIds,
              toEmployeeId: targetEmp === "unassigned" ? null : targetEmp,
              reason: reason.trim(),
              transferType:
                targetEmp === "unassigned"
                  ? "unassign"
                  : sourceEmp === "unassigned"
                    ? "initial_allocation"
                    : "reassignment",
            }
          : {
              mode: "filter",
              fromEmployeeId: sourceEmp,
              toEmployeeId: targetEmp === "unassigned" ? null : targetEmp,
              statuses: selectedStatuses,
              callFilter,
              search: filterSearch.trim() || undefined,
              countMode,
              count: countMode === "custom" ? Number(customCount || 0) : 0,
              sortOrder,
              reason: reason.trim(),
            };

      const res = await api.post<{ transferredCount: number; toEmployee: string }>(
        "/api/transfers",
        payload
      );

      setBanner({
        type: "ok",
        text: `Transferred ${res.transferredCount.toLocaleString()} leads from ${sourceName} → ${res.toEmployee}.`,
      });
      setSelectedIds([]);
      await Promise.all([loadBreakdown(), loadTransfersLog()]);
      if (mode === "manual") await loadManualLeads();
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Transfer failed",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportCsv = async () => {
    try {
      const sp = new URLSearchParams({ exportAll: "true" });
      if (logEmployeeFilter !== "all") sp.set("employeeId", logEmployeeFilter);
      if (logTypeFilter !== "all") sp.set("transferType", logTypeFilter);
      if (logDatePreset !== "all") sp.set("datePreset", logDatePreset);
      if (logSearch.trim()) sp.set("search", logSearch.trim());

      const res = await api.get<{ transfers: TransferRow[] }>(
        `/api/transfers?${sp.toString()}`
      );
      if (!res.transfers || res.transfers.length === 0) return;

      exportToCsv(
        "lead_transfer_audit.csv",
        res.transfers.map((t) => ({
          Date: formatDateTime(t.transferredAt),
          Candidate: t.candidateId?.name || "",
          Phone: t.candidateId?.phone || "",
          FromOwner: t.fromEmployeeId?.name || "Unassigned Pool",
          ToOwner: t.toEmployeeId?.name || "Unassigned Pool",
          Type: t.transferType,
          PreviousStatus: t.previousStatus || "",
          Reason: t.reason,
          TransferredBy: t.transferredBy?.name || "",
        }))
      );
    } catch {
      // ignore
    }
  };

  if (!authLoading && !isAdmin) {
    return (
      <AppShell title="Lead Transfer Console" subtitle="Admin access required">
        <SurfaceCard className="p-10 text-center">
          <p className="text-sm font-semibold text-slate-700">
            Only administrators can transfer leads.
          </p>
        </SurfaceCard>
      </AppShell>
    );
  }

  const startRow = totalCount === 0 ? 0 : (page - 1) * limit + 1;
  const endRow = Math.min(totalCount, page * limit);

  return (
    <AppShell
      title="Lead Transfer Console"
      subtitle="One-way bulk or status-based transfers (e.g., move all/100 Not-Taking leads to another agent or Unassigned Pool)"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/swaps"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white hover:bg-[#EEF2FF] text-[#4C5CE5] text-xs font-semibold shadow-2xs transition"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Swap Shift & Interchange ↔
          </Link>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={totalCount === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#4C5CE5] hover:bg-[#3d4cd4] text-white text-xs font-semibold shadow-sm disabled:opacity-50 cursor-pointer transition"
          >
            <Download className="w-3.5 h-3.5" />
            Export Audit CSV
          </button>
        </div>
      }
    >
      {/* Team Load Quick Selector Strip */}
      <SurfaceCard className="p-4 mb-5">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-[#4C5CE5]" />
            Click Any Pool to Load as Source
          </span>
          <span className="text-[11px] text-slate-400">
            Total Audit Events: <strong>{totalCount.toLocaleString()}</strong>
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSourceEmp("unassigned")}
            className={`px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition ${
              sourceEmp === "unassigned"
                ? "bg-[#4C5CE5] border-[#4C5CE5] text-white"
                : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
            }`}
          >
            Unassigned Pool ({unassignedCount.toLocaleString()})
          </button>
          {employees.map((e) => (
            <button
              key={e._id}
              type="button"
              onClick={() => setSourceEmp(e._id)}
              className={`px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition ${
                sourceEmp === e._id
                  ? "bg-[#4C5CE5] border-[#4C5CE5] text-white"
                  : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
              }`}
            >
              {e.name} ({(empCountMap[e._id] || 0).toLocaleString()})
            </button>
          ))}
        </div>
      </SurfaceCard>

      {banner && (
        <div
          className={`mb-5 px-4 py-3 rounded-2xl border flex items-center justify-between gap-3 text-xs font-semibold ${
            banner.type === "ok"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-700"
          }`}
        >
          <span className="flex items-center gap-2">
            {banner.type === "ok" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            {banner.text}
          </span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="opacity-60 hover:opacity-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Transfer Form */}
      <SurfaceCard className="p-6 mb-6">
        <form onSubmit={executeTransfer} className="space-y-5">
          {/* Source -> Destination */}
          <div className="grid grid-cols-1 md:grid-cols-11 gap-3 items-end">
            <div className="md:col-span-5">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Transfer From (Source)
              </label>
              <select
                value={sourceEmp}
                onChange={(e) => setSourceEmp(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-semibold text-slate-900"
              >
                <option value="unassigned">
                  Unassigned Pool ({unassignedCount.toLocaleString()} leads)
                </option>
                {employees.map((e) => (
                  <option key={e._id} value={e._id}>
                    {e.name} ({e.employeeCode}) • {(empCountMap[e._id] || 0).toLocaleString()} leads
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-1 flex justify-center pb-2.5 text-[#4C5CE5]">
              <ArrowRight className="w-5 h-5" />
            </div>

            <div className="md:col-span-5">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Transfer To (Destination)
              </label>
              <select
                value={targetEmp}
                onChange={(e) => setTargetEmp(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-semibold text-slate-900"
              >
                <option value="">Select Destination</option>
                {employees.map((e) => (
                  <option key={e._id} value={e._id}>
                    {e.name} ({e.employeeCode}) • {(empCountMap[e._id] || 0).toLocaleString()} leads
                  </option>
                ))}
                <option value="unassigned">Return to Unassigned Pool</option>
              </select>
            </div>
          </div>

          {/* Mode Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setMode("filter")}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
                  mode === "filter"
                    ? "bg-[#4C5CE5] text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200/70"
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                By Status & Count (Smart Bulk)
              </button>
              <button
                type="button"
                onClick={() => setMode("manual")}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
                  mode === "manual"
                    ? "bg-[#4C5CE5] text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200/70"
                }`}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                Pick Specific Leads
              </button>
            </div>

            <div className="text-xs text-slate-600">
              Source Total: <strong>{breakdown.totalSourceLeads.toLocaleString()}</strong> •
              Not-Taking:{" "}
              <strong className="text-amber-700">
                {breakdown.notTakingCount.toLocaleString()}
              </strong>
            </div>
          </div>

          {mode === "filter" ? (
            <div className="space-y-4 p-4 rounded-2xl bg-[#F8FAFF] border border-indigo-100">
              <div>
                <p className="text-xs font-bold text-slate-800 mb-2 flex items-center gap-1.5">
                  <PhoneOff className="w-3.5 h-3.5 text-amber-600" />
                  Select Status Preset or Custom Status Combination
                </p>
                <div className="flex flex-wrap gap-2 mb-2.5">
                  {STATUS_PRESETS.map((p) => {
                    const isExact =
                      p.statuses.length === selectedStatuses.length &&
                      p.statuses.every((s) => selectedStatuses.includes(s));
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setSelectedStatuses([...p.statuses])}
                        className={`px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition ${
                          isExact
                            ? `${p.accent} ring-2 ring-[#4C5CE5]/20`
                            : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {ALL_STATUSES.map((st) => {
                    const active = selectedStatuses.includes(st);
                    const cnt = breakdown.statusCounts[st] ?? 0;
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => toggleStatus(st)}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition ${
                          active
                            ? "bg-[#4C5CE5] border-[#4C5CE5] text-white"
                            : "bg-white border-slate-200 text-slate-600 hover:border-indigo-300"
                        }`}
                      >
                        {st} ({cnt})
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Call Attempts
                  </label>
                  <select
                    value={callFilter}
                    onChange={(e) => setCallFilter(e.target.value as CallFilter)}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-800"
                  >
                    <option value="any">Any Call Attempts</option>
                    <option value="untouched">0 Calls (Untouched)</option>
                    <option value="attempted_1_plus">1+ Calls</option>
                    <option value="attempted_3_plus">3+ Calls</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    City / Name / Phone
                  </label>
                  <input
                    value={filterSearch}
                    onChange={(e) => setFilterSearch(e.target.value)}
                    placeholder="Optional keyword..."
                    className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-800"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Pick Order
                  </label>
                  <select
                    value={sortOrder}
                    onChange={(e) => setSortOrder(e.target.value as SortOrder)}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-800"
                  >
                    <option value="oldest">Oldest First</option>
                    <option value="newest">Newest First</option>
                    <option value="least_calls">Least Calls First</option>
                    <option value="most_calls">Most Calls First</option>
                    <option value="random">Random Shuffle</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Quantity ({breakdown.matchedCount} matched)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setCountMode("all")}
                      className={`px-2.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                        countMode === "all"
                          ? "bg-[#4C5CE5] text-white"
                          : "bg-white border border-slate-200 text-slate-700"
                      }`}
                    >
                      All
                    </button>
                    <button
                      type="button"
                      onClick={() => setCountMode("custom")}
                      className={`px-2.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                        countMode === "custom"
                          ? "bg-[#4C5CE5] text-white"
                          : "bg-white border border-slate-200 text-slate-700"
                      }`}
                    >
                      Custom
                    </button>
                    {countMode === "custom" && (
                      <input
                        type="number"
                        min={1}
                        max={breakdown.matchedCount || undefined}
                        value={customCount}
                        onChange={(e) => setCustomCount(e.target.value)}
                        className="w-20 px-2.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-900"
                      />
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 flex-1">
                  <div className="relative flex-1 min-w-48">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      value={manualSearch}
                      onChange={(e) => setManualSearch(e.target.value)}
                      placeholder="Search name, phone, or city..."
                      className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs"
                    />
                  </div>
                  <select
                    value={manualStatus}
                    onChange={(e) => setManualStatus(e.target.value)}
                    className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold"
                  >
                    <option value="all">All Statuses</option>
                    {ALL_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedIds(
                      selectedIds.length === manualLeads.length
                        ? []
                        : manualLeads.map((c) => c._id)
                    )
                  }
                  className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-[#4C5CE5] cursor-pointer"
                >
                  {selectedIds.length === manualLeads.length && manualLeads.length > 0
                    ? "Deselect All"
                    : `Select Visible (${manualLeads.length})`}
                </button>
              </div>

              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 rounded-xl bg-white border border-slate-200">
                {manualLeads.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-8">
                    No leads found in {sourceName} matching this filter.
                  </p>
                ) : (
                  manualLeads.map((c) => {
                    const checked = selectedIds.includes(c._id);
                    return (
                      <button
                        key={c._id}
                        type="button"
                        onClick={() =>
                          setSelectedIds((prev) =>
                            checked ? prev.filter((x) => x !== c._id) : [...prev, c._id]
                          )
                        }
                        className={`w-full flex items-center justify-between px-4 py-2.5 text-left text-xs cursor-pointer transition ${
                          checked ? "bg-indigo-50/70" : "hover:bg-slate-50"
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          {checked ? (
                            <CheckSquare className="w-4 h-4 text-[#4C5CE5] shrink-0" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-400 shrink-0" />
                          )}
                          <span className="font-bold text-slate-900 truncate">{c.name}</span>
                          <span className="text-slate-400 font-mono">{c.phone}</span>
                          {c.city && (
                            <span className="text-slate-400 hidden sm:inline">• {c.city}</span>
                          )}
                        </span>
                        <StatusBadge status={c.status} />
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Reason & Execute Bar */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <div className="md:col-span-2">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Transfer Reason *
              </label>
              <input
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Reason for transferring leads..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900"
              />
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {REASON_PRESETS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setReason(r)}
                    className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-indigo-50 text-[10px] font-semibold text-slate-600 cursor-pointer"
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col items-end gap-2">
              <p className="text-xs font-bold text-[#141b2d]">
                Moving{" "}
                <span className="text-[#4C5CE5]">{plannedCount.toLocaleString()}</span>{" "}
                leads → {targetName}
              </p>
              <button
                type="submit"
                disabled={submitting || plannedCount === 0 || sourceEmp === targetEmp}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#4C5CE5] to-violet-600 hover:from-[#3d4cd4] hover:to-violet-700 text-white text-xs font-bold shadow-sm disabled:opacity-50 cursor-pointer transition"
              >
                <ArrowRightLeft className="w-4 h-4" />
                {submitting
                  ? "Transferring..."
                  : `Transfer ${plannedCount.toLocaleString()} Leads`}
              </button>
            </div>
          </div>
        </form>
      </SurfaceCard>

      {/* Audit History Table with Search, Filters & Pagination */}
      <SurfaceCard className="overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-[#141b2d]">Transfer Audit History</h2>
            <p className="text-xs text-slate-500">
              {totalCount.toLocaleString()} lead transfers recorded
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                value={logSearch}
                onChange={(e) => {
                  setLogSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search lead, phone, reason..."
                className="pl-8 pr-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs w-52"
              />
            </div>

            <select
              value={logEmployeeFilter}
              onChange={(e) => {
                setLogEmployeeFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700"
            >
              <option value="all">All Employees</option>
              {employees.map((e) => (
                <option key={e._id} value={e._id}>
                  {e.name}
                </option>
              ))}
            </select>

            <select
              value={logTypeFilter}
              onChange={(e) => {
                setLogTypeFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700"
            >
              <option value="all">All Types</option>
              <option value="reassignment">Reassignment</option>
              <option value="bulk">Bulk Rule</option>
              <option value="initial_allocation">Initial Allocation</option>
              <option value="unassign">Unassign</option>
              <option value="individual">Individual</option>
            </select>

            <div className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={logDatePreset}
                onChange={(e) => {
                  setLogDatePreset(e.target.value);
                  setPage(1);
                }}
                className="bg-transparent font-semibold text-slate-700 focus:outline-none"
              >
                <option value="all">All Time</option>
                <option value="today">Today</option>
                <option value="7d">Last 7 Days</option>
                <option value="30d">Last 30 Days</option>
                <option value="month">This Month</option>
              </select>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-5">Lead</th>
                <th className="py-3 px-4">From</th>
                <th className="py-3 px-4">To</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Reason</th>
                <th className="py-3 px-5">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {logLoading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    Loading transfer audit history...
                  </td>
                </tr>
              ) : transfers.length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    <EmptyState
                      icon={ArrowRightLeft}
                      title="No transfer logs found"
                      description="Transfer leads above or adjust your search/filter criteria."
                    />
                  </td>
                </tr>
              ) : (
                transfers.map((t) => (
                  <tr key={t._id} className="hover:bg-indigo-50/20">
                    <td className="py-3 px-5">
                      {t.candidateId ? (
                        <Link
                          href={`/candidates/${t.candidateId._id}`}
                          className="font-bold text-slate-900 hover:text-[#4C5CE5]"
                        >
                          {t.candidateId.name}
                        </Link>
                      ) : (
                        <span className="font-semibold text-slate-500">Lead</span>
                      )}
                      <p className="text-[11px] text-slate-400 font-mono">
                        {t.candidateId?.phone || ""}
                      </p>
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-700">
                      {t.fromEmployeeId?.name || "Unassigned Pool"}
                    </td>
                    <td className="py-3 px-4 font-bold text-[#4C5CE5]">
                      {t.toEmployeeId?.name || "Unassigned Pool"}
                    </td>
                    <td className="py-3 px-4">
                      <StatusBadge status={t.transferType} />
                    </td>
                    <td className="py-3 px-4 text-slate-600 max-w-xs truncate">
                      {t.reason}
                    </td>
                    <td className="py-3 px-5 text-[11px] text-slate-500 whitespace-nowrap">
                      {formatDateTime(t.transferredAt)}
                      {t.transferredBy?.name ? ` • ${t.transferredBy.name}` : ""}
                    </td>
                  </tr>
                ))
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
      </SurfaceCard>
    </AppShell>
  );
}
