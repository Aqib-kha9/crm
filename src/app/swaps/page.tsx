"use client";

import React, { useEffect, useState, useCallback, useMemo } from "react";
import Link from "next/link";
import {
  RefreshCw,
  ArrowRightLeft,
  ArrowRight,
  RotateCcw,
  Search,
  CheckSquare,
  Square,
  Download,
  SlidersHorizontal,
  PhoneOff,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Users,
  Calendar,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { AvatarInitials, EmptyState, SurfaceCard } from "@/components/UiPrimitives";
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
  hint: string;
  statuses: string[];
  accent: string;
}[] = [
  {
    id: "not_taking",
    label: "Not Taking Calls",
    hint: "Not Received + Busy + Switched Off",
    statuses: ["Not Received", "Busy", "Switched Off"],
    accent: "bg-amber-50 border-amber-300 text-amber-800",
  },
  {
    id: "untouched",
    label: "Untouched (New)",
    hint: "New leads",
    statuses: ["New"],
    accent: "bg-indigo-50 border-indigo-300 text-indigo-800",
  },
  {
    id: "callback",
    label: "Call Back",
    hint: "Scheduled / requested callbacks",
    statuses: ["Call Back"],
    accent: "bg-sky-50 border-sky-300 text-sky-800",
  },
  {
    id: "interested",
    label: "Interested",
    hint: "Interested prospects",
    statuses: ["Interested"],
    accent: "bg-emerald-50 border-emerald-300 text-emerald-800",
  },
  {
    id: "not_interested",
    label: "Not Interested",
    hint: "Not Interested",
    statuses: ["Not Interested"],
    accent: "bg-rose-50 border-rose-300 text-rose-800",
  },
  {
    id: "all",
    label: "All Statuses",
    hint: "Every lead regardless of status",
    statuses: [],
    accent: "bg-slate-100 border-slate-300 text-slate-800",
  },
];

const REASON_PRESETS = [
  "Not-taking calls redistribution",
  "Shift swap & workload balance",
  "Employee leave / absent coverage",
  "Follow-up re-engagement pool",
];

interface EmployeeOption {
  _id: string;
  name: string;
  employeeCode: string;
  isActive: boolean;
  metrics?: {
    assignedCandidates: number;
    totalCalls: number;
  };
}

interface CandidateMini {
  _id: string;
  name: string;
  phone: string;
  city?: string;
  status: string;
  totalCalls?: number;
}

interface EmpBreakdown {
  totalAssigned: number;
  notTakingCount: number;
  matchedCount: number;
  statusCounts: Record<string, number>;
}

interface SwapRow {
  _id: string;
  employee1Id?: { _id: string; name: string; employeeCode: string };
  employee2Id?: { _id: string; name: string; employeeCode: string };
  initiatedBy?: { _id: string; name: string; employeeCode: string };
  reversedBy?: { _id: string; name: string; employeeCode: string };
  emp1ToEmp2Count: number;
  emp2ToEmp1Count: number;
  reason: string;
  notes?: string;
  status: string;
  swappedAt: string;
  reversedAt?: string;
}

interface SwapStats {
  totalSwaps: number;
  completedSwaps: number;
  reversedSwaps: number;
  totalLeadsMoved: number;
}

type ExchangeType = "swap" | "one_way_1_to_2" | "one_way_2_to_1";
type ExchangeMode = "rule" | "bulk_count" | "manual";
type SortOrder = "oldest" | "newest" | "random" | "least_calls" | "most_calls";
type CallFilter = "any" | "untouched" | "attempted_1_plus" | "attempted_3_plus";

export default function SwapsPage() {
  const { user, loading: authLoading } = useAuth();
  const isAdmin = user?.role === "admin";

  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [emp1Id, setEmp1Id] = useState("");
  const [emp2Id, setEmp2Id] = useState("");
  const [exchangeType, setExchangeType] = useState<ExchangeType>("swap");
  const [mode, setMode] = useState<ExchangeMode>("rule");

  // Smart rule filters
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>(NOT_TAKING_STATUSES);
  const [callFilter, setCallFilter] = useState<CallFilter>("any");
  const [ruleSearch, setRuleSearch] = useState("");
  const [sortOrder, setSortOrder] = useState<SortOrder>("oldest");

  const [emp1CountMode, setEmp1CountMode] = useState<"all" | "custom">("all");
  const [emp1CustomCount, setEmp1CustomCount] = useState<string>("100");
  const [emp2CountMode, setEmp2CountMode] = useState<"all" | "custom">("all");
  const [emp2CustomCount, setEmp2CustomCount] = useState<string>("100");

  // Breakdown counts for Emp 1 & Emp 2
  const [breakdown, setBreakdown] = useState<{
    emp1: EmpBreakdown | null;
    emp2: EmpBreakdown | null;
  }>({ emp1: null, emp2: null });
  const [breakdownLoading, setBreakdownLoading] = useState(false);

  // Bulk count mode
  const [bulkCount1, setBulkCount1] = useState("50");
  const [bulkCount2, setBulkCount2] = useState("50");

  // Manual pick mode
  const [emp1Leads, setEmp1Leads] = useState<CandidateMini[]>([]);
  const [emp2Leads, setEmp2Leads] = useState<CandidateMini[]>([]);
  const [emp1Sel, setEmp1Sel] = useState<string[]>([]);
  const [emp2Sel, setEmp2Sel] = useState<string[]>([]);
  const [emp1ManualSearch, setEmp1ManualSearch] = useState("");
  const [emp2ManualSearch, setEmp2ManualSearch] = useState("");
  const [emp1ManualStatus, setEmp1ManualStatus] = useState("all");
  const [emp2ManualStatus, setEmp2ManualStatus] = useState("all");

  // Reason & feedback
  const [reason, setReason] = useState("Not-taking calls redistribution");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [banner, setBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Audit Log state
  const [swaps, setSwaps] = useState<SwapRow[]>([]);
  const [stats, setStats] = useState<SwapStats>({
    totalSwaps: 0,
    completedSwaps: 0,
    reversedSwaps: 0,
    totalLeadsMoved: 0,
  });
  const [logLoading, setLogLoading] = useState(true);
  const [logPage, setLogPage] = useState(1);
  const [logLimit, setLogLimit] = useState(15);
  const [logTotalCount, setLogTotalCount] = useState(0);
  const [logTotalPages, setLogTotalPages] = useState(1);
  const [logStatus, setLogStatus] = useState("all");
  const [logEmpFilter, setLogEmpFilter] = useState("all");
  const [logSearch, setLogSearch] = useState("");
  const [logDatePreset, setLogDatePreset] = useState("all");

  const emp1Obj = useMemo(
    () => employees.find((e) => e._id === emp1Id),
    [employees, emp1Id]
  );
  const emp2Obj = useMemo(
    () => employees.find((e) => e._id === emp2Id),
    [employees, emp2Id]
  );

  const loadEmployees = useCallback(async () => {
    try {
      const res = await api.get<{ employees: EmployeeOption[] }>(
        "/api/employees?role=employee&activeOnly=true"
      );
      setEmployees(res.employees || []);
      if (res.employees && res.employees.length >= 2) {
        setEmp1Id((prev) => prev || res.employees[0]._id);
        setEmp2Id((prev) => prev || res.employees[1]._id);
      } else if (res.employees && res.employees.length === 1) {
        setEmp1Id((prev) => prev || res.employees[0]._id);
      }
    } catch {
      // ignore
    }
  }, []);

  const loadBreakdown = useCallback(async () => {
    if (!emp1Id && !emp2Id) return;
    setBreakdownLoading(true);
    try {
      const sp = new URLSearchParams({ mode: "breakdown" });
      if (emp1Id) sp.set("emp1Id", emp1Id);
      if (emp2Id) sp.set("emp2Id", emp2Id);
      if (selectedStatuses.length > 0) {
        sp.set("statuses", selectedStatuses.join(","));
      }
      sp.set("callFilter", callFilter);
      if (ruleSearch.trim()) sp.set("search", ruleSearch.trim());

      const res = await api.get<{
        emp1: EmpBreakdown | null;
        emp2: EmpBreakdown | null;
      }>(`/api/swaps?${sp.toString()}`);
      setBreakdown(res);
    } catch {
      // ignore
    } finally {
      setBreakdownLoading(false);
    }
  }, [emp1Id, emp2Id, selectedStatuses, callFilter, ruleSearch]);

  const loadManualLists = useCallback(async () => {
    if (mode !== "manual") return;
    try {
      const [r1, r2] = await Promise.all([
        emp1Id
          ? api.get<{ candidates: CandidateMini[] }>(
              `/api/candidates?assignedTo=${emp1Id}&limit=250${
                emp1ManualStatus !== "all"
                  ? `&status=${encodeURIComponent(emp1ManualStatus)}`
                  : ""
              }${
                emp1ManualSearch.trim()
                  ? `&search=${encodeURIComponent(emp1ManualSearch.trim())}`
                  : ""
              }`
            )
          : Promise.resolve({ candidates: [] }),
        emp2Id
          ? api.get<{ candidates: CandidateMini[] }>(
              `/api/candidates?assignedTo=${emp2Id}&limit=250${
                emp2ManualStatus !== "all"
                  ? `&status=${encodeURIComponent(emp2ManualStatus)}`
                  : ""
              }${
                emp2ManualSearch.trim()
                  ? `&search=${encodeURIComponent(emp2ManualSearch.trim())}`
                  : ""
              }`
            )
          : Promise.resolve({ candidates: [] }),
      ]);
      setEmp1Leads(r1.candidates || []);
      setEmp2Leads(r2.candidates || []);
    } catch {
      // ignore
    }
  }, [
    mode,
    emp1Id,
    emp2Id,
    emp1ManualStatus,
    emp1ManualSearch,
    emp2ManualStatus,
    emp2ManualSearch,
  ]);

  const loadAuditLog = useCallback(async () => {
    setLogLoading(true);
    try {
      const sp = new URLSearchParams({
        page: String(logPage),
        limit: String(logLimit),
      });
      if (logStatus !== "all") sp.set("status", logStatus);
      if (logEmpFilter !== "all") sp.set("employeeId", logEmpFilter);
      if (logSearch.trim()) sp.set("search", logSearch.trim());
      if (logDatePreset !== "all") sp.set("datePreset", logDatePreset);

      const res = await api.get<{
        swaps: SwapRow[];
        totalCount: number;
        totalPages: number;
        stats: SwapStats;
      }>(`/api/swaps?${sp.toString()}`);

      setSwaps(res.swaps || []);
      setLogTotalCount(res.totalCount || 0);
      setLogTotalPages(res.totalPages || 1);
      if (res.stats) setStats(res.stats);
    } catch {
      // ignore
    } finally {
      setLogLoading(false);
    }
  }, [logPage, logLimit, logStatus, logEmpFilter, logSearch, logDatePreset]);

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
      loadManualLists();
    }
  }, [authLoading, isAdmin, mode, loadManualLists]);

  useEffect(() => {
    if (!authLoading && isAdmin) {
      loadAuditLog();
    }
  }, [authLoading, isAdmin, loadAuditLog]);

  useEffect(() => {
    setEmp1Sel([]);
  }, [emp1Id]);

  useEffect(() => {
    setEmp2Sel([]);
  }, [emp2Id]);

  const toggleStatus = (status: string) => {
    setSelectedStatuses((prev) =>
      prev.includes(status) ? prev.filter((s) => s !== status) : [...prev, status]
    );
  };

  const applyPreset = (statuses: string[]) => {
    setSelectedStatuses([...statuses]);
  };

  const flipEmployees = () => {
    const a = emp1Id;
    const b = emp2Id;
    setEmp1Id(b);
    setEmp2Id(a);
    setEmp1Sel([]);
    setEmp2Sel([]);
  };

  // Computed planned counts
  const move1Enabled = exchangeType !== "one_way_2_to_1";
  const move2Enabled = exchangeType !== "one_way_1_to_2";

  const emp1Matched = breakdown.emp1?.matchedCount ?? 0;
  const emp2Matched = breakdown.emp2?.matchedCount ?? 0;

  const plannedMove1 = useMemo(() => {
    if (!move1Enabled) return 0;
    if (mode === "manual") return emp1Sel.length;
    if (mode === "bulk_count") {
      return Math.min(breakdown.emp1?.totalAssigned ?? 0, Math.max(0, Number(bulkCount1 || 0)));
    }
    return emp1CountMode === "all"
      ? emp1Matched
      : Math.min(emp1Matched, Math.max(0, Number(emp1CustomCount || 0)));
  }, [
    move1Enabled,
    mode,
    emp1Sel.length,
    breakdown.emp1?.totalAssigned,
    bulkCount1,
    emp1CountMode,
    emp1Matched,
    emp1CustomCount,
  ]);

  const plannedMove2 = useMemo(() => {
    if (!move2Enabled) return 0;
    if (mode === "manual") return emp2Sel.length;
    if (mode === "bulk_count") {
      return Math.min(breakdown.emp2?.totalAssigned ?? 0, Math.max(0, Number(bulkCount2 || 0)));
    }
    return emp2CountMode === "all"
      ? emp2Matched
      : Math.min(emp2Matched, Math.max(0, Number(emp2CustomCount || 0)));
  }, [
    move2Enabled,
    mode,
    emp2Sel.length,
    breakdown.emp2?.totalAssigned,
    bulkCount2,
    emp2CountMode,
    emp2Matched,
    emp2CustomCount,
  ]);

  const handleEqualBalance = () => {
    const minMatch = Math.min(emp1Matched, emp2Matched);
    setEmp1CountMode("custom");
    setEmp2CountMode("custom");
    setEmp1CustomCount(String(minMatch));
    setEmp2CustomCount(String(minMatch));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    if (!emp1Id || !emp2Id) {
      setBanner({ type: "err", text: "Please select both Employee 1 and Employee 2." });
      return;
    }
    if (emp1Id === emp2Id) {
      setBanner({ type: "err", text: "Employee 1 and Employee 2 must be different." });
      return;
    }
    if (plannedMove1 === 0 && plannedMove2 === 0) {
      setBanner({
        type: "err",
        text: "0 leads selected or matched on the active side(s). Adjust filters or counts.",
      });
      return;
    }
    if (!reason.trim() || reason.trim().length < 2) {
      setBanner({ type: "err", text: "Please provide a clear reason." });
      return;
    }

    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        employee1Id: emp1Id,
        employee2Id: emp2Id,
        exchangeType,
        reason: reason.trim(),
        notes: notes.trim() || undefined,
      };

      if (mode === "manual") {
        payload.emp1CandidateIds = move1Enabled ? emp1Sel : [];
        payload.emp2CandidateIds = move2Enabled ? emp2Sel : [];
      } else if (mode === "bulk_count") {
        payload.emp1Rule = move1Enabled
          ? {
              statuses: [],
              callFilter: "any",
              countMode: "custom",
              count: Number(bulkCount1 || 0),
              sortOrder,
            }
          : undefined;
        payload.emp2Rule = move2Enabled
          ? {
              statuses: [],
              callFilter: "any",
              countMode: "custom",
              count: Number(bulkCount2 || 0),
              sortOrder,
            }
          : undefined;
      } else {
        // Smart Rule Mode
        if (move1Enabled) {
          payload.emp1Rule = {
            statuses: selectedStatuses,
            callFilter,
            search: ruleSearch.trim() || undefined,
            countMode: emp1CountMode,
            count: emp1CountMode === "custom" ? Number(emp1CustomCount || 0) : 0,
            sortOrder,
          };
        }
        if (move2Enabled) {
          payload.emp2Rule = {
            statuses: selectedStatuses,
            callFilter,
            search: ruleSearch.trim() || undefined,
            countMode: emp2CountMode,
            count: emp2CountMode === "custom" ? Number(emp2CustomCount || 0) : 0,
            sortOrder,
          };
        }
      }

      const res = await api.post<{
        movedEmp1ToEmp2: number;
        movedEmp2ToEmp1: number;
      }>("/api/swaps", payload);

      setBanner({
        type: "ok",
        text: `Exchange completed: ${res.movedEmp1ToEmp2} leads moved (${
          emp1Obj?.name || "Emp 1"
        } → ${emp2Obj?.name || "Emp 2"}) & ${res.movedEmp2ToEmp1} leads moved (${
          emp2Obj?.name || "Emp 2"
        } → ${emp1Obj?.name || "Emp 1"}).`,
      });

      setEmp1Sel([]);
      setEmp2Sel([]);
      setNotes("");
      await Promise.all([loadBreakdown(), loadAuditLog(), loadEmployees()]);
      if (mode === "manual") await loadManualLists();
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to execute exchange",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const reverseSwap = async (swapId: string) => {
    if (!confirm("Reverse this exchange and restore all leads to their previous owners?")) {
      return;
    }
    try {
      await api.post(`/api/swaps/${swapId}/reverse`, {});
      setBanner({
        type: "ok",
        text: "Swap reversed cleanly and leads restored to original employees.",
      });
      await Promise.all([loadAuditLog(), loadBreakdown(), loadEmployees()]);
      if (mode === "manual") await loadManualLists();
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to reverse swap",
      });
    }
  };

  const exportAuditCsv = () => {
    if (swaps.length === 0) return;
    exportToCsv(
      `swap_shift_audit_page_${logPage}.csv`,
      swaps.map((s) => ({
        Date: formatDateTime(s.swappedAt),
        Employee1: s.employee1Id?.name || "",
        Emp1ToEmp2Count: s.emp1ToEmp2Count,
        Employee2: s.employee2Id?.name || "",
        Emp2ToEmp1Count: s.emp2ToEmp1Count,
        Reason: s.reason,
        Notes: s.notes || "",
        InitiatedBy: s.initiatedBy?.name || "",
        Status: s.status,
      }))
    );
  };

  if (!authLoading && !isAdmin) {
    return (
      <AppShell title="Swap Shift & Data Exchange" subtitle="Admin access required">
        <SurfaceCard className="p-10 text-center">
          <p className="text-sm font-semibold text-slate-700">
            Only administrators can manage swap shifts and bulk lead exchanges.
          </p>
        </SurfaceCard>
      </AppShell>
    );
  }

  const startRow = logTotalCount === 0 ? 0 : (logPage - 1) * logLimit + 1;
  const endRow = Math.min(logTotalCount, logPage * logLimit);

  return (
    <AppShell
      title="Swap Shift & Smart Lead Exchange"
      subtitle="Move or interchange 'Not Taking Call' or any status leads (100, custom N, or all) between employees — with instant 1-click Reverse"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/transfers"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white hover:bg-[#EEF2FF] text-[#4C5CE5] text-xs font-semibold shadow-2xs transition"
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            Lead Transfer Console
          </Link>
          <button
            type="button"
            onClick={exportAuditCsv}
            disabled={swaps.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#4C5CE5] hover:bg-[#3d4cd4] text-white text-xs font-semibold shadow-sm disabled:opacity-50 cursor-pointer transition"
          >
            <Download className="w-3.5 h-3.5" />
            Export Log CSV
          </button>
        </div>
      }
    >
      {/* Top KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <button
          type="button"
          onClick={() => {
            setLogStatus("all");
            setLogPage(1);
          }}
          className={`text-left p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)] border transition cursor-pointer ${
            logStatus === "all" ? "border-[#4C5CE5]/50 ring-2 ring-[#4C5CE5]/10" : "border-white"
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Total Exchanges</span>
            <RefreshCw className="w-4 h-4 text-[#4C5CE5]" />
          </div>
          <p className="text-2xl font-bold text-[#141b2d] mt-1.5 tabular-nums">
            {stats.totalSwaps.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">Click to view all logs</p>
        </button>

        <div className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)] border border-white">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Leads Moved / Swapped</span>
            <Users className="w-4 h-4 text-violet-600" />
          </div>
          <p className="text-2xl font-bold text-[#141b2d] mt-1.5 tabular-nums">
            {stats.totalLeadsMoved.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">Call history preserved</p>
        </div>

        <button
          type="button"
          onClick={() => {
            setLogStatus("completed");
            setLogPage(1);
          }}
          className={`text-left p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)] border transition cursor-pointer ${
            logStatus === "completed"
              ? "border-emerald-400 ring-2 ring-emerald-500/15"
              : "border-white"
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Active Completed</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold text-emerald-700 mt-1.5 tabular-nums">
            {stats.completedSwaps.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">Reversible anytime</p>
        </button>

        <button
          type="button"
          onClick={() => {
            setLogStatus("reversed");
            setLogPage(1);
          }}
          className={`text-left p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)] border transition cursor-pointer ${
            logStatus === "reversed"
              ? "border-amber-400 ring-2 ring-amber-500/15"
              : "border-white"
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Reversed Logs</span>
            <RotateCcw className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-bold text-amber-700 mt-1.5 tabular-nums">
            {stats.reversedSwaps.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">Restored to prior owner</p>
        </button>
      </div>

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
            className="text-current opacity-60 hover:opacity-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Smart Exchange Studio */}
      <SurfaceCard className="p-6 mb-6">
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Step 1: Select Employees & Direction */}
          <div className="grid grid-cols-1 lg:grid-cols-11 gap-4 items-center">
            <div className="lg:col-span-4">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Employee 1
              </label>
              <select
                value={emp1Id}
                onChange={(e) => setEmp1Id(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#4C5CE5]/25"
              >
                <option value="">Select Employee 1</option>
                {employees.map((e) => (
                  <option key={e._id} value={e._id}>
                    {e.name} ({e.employeeCode}) • {e.metrics?.assignedCandidates ?? 0} leads
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-3 flex flex-col items-center justify-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Direction
              </span>
              <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 border border-slate-200/80 gap-1">
                <button
                  type="button"
                  onClick={() => setExchangeType("swap")}
                  title="Interchange both ways"
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition ${
                    exchangeType === "swap"
                      ? "bg-[#4C5CE5] text-white shadow-xs"
                      : "text-slate-600 hover:bg-white"
                  }`}
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  Swap ↔
                </button>
                <button
                  type="button"
                  onClick={() => setExchangeType("one_way_1_to_2")}
                  title="One-way transfer Emp 1 to Emp 2"
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition ${
                    exchangeType === "one_way_1_to_2"
                      ? "bg-[#4C5CE5] text-white shadow-xs"
                      : "text-slate-600 hover:bg-white"
                  }`}
                >
                  1 → 2
                </button>
                <button
                  type="button"
                  onClick={() => setExchangeType("one_way_2_to_1")}
                  title="One-way transfer Emp 2 to Emp 1"
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition ${
                    exchangeType === "one_way_2_to_1"
                      ? "bg-[#4C5CE5] text-white shadow-xs"
                      : "text-slate-600 hover:bg-white"
                  }`}
                >
                  2 → 1
                </button>
                <button
                  type="button"
                  onClick={flipEmployees}
                  title="Flip Employee 1 and Employee 2"
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-white hover:text-[#4C5CE5] cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="lg:col-span-4">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Employee 2
              </label>
              <select
                value={emp2Id}
                onChange={(e) => setEmp2Id(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#4C5CE5]/25"
              >
                <option value="">Select Employee 2</option>
                {employees.map((e) => (
                  <option key={e._id} value={e._id}>
                    {e.name} ({e.employeeCode}) • {e.metrics?.assignedCandidates ?? 0} leads
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Live Employee Status Cards */}
          {(emp1Obj || emp2Obj) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {[
                {
                  emp: emp1Obj,
                  info: breakdown.emp1,
                  tag: "Employee 1",
                  moving: move1Enabled,
                },
                {
                  emp: emp2Obj,
                  info: breakdown.emp2,
                  tag: "Employee 2",
                  moving: move2Enabled,
                },
              ].map((slot, idx) => (
                <div
                  key={idx}
                  className={`p-4 rounded-2xl border transition ${
                    slot.moving
                      ? "bg-slate-50/90 border-slate-200"
                      : "bg-slate-50/40 border-slate-200/50 opacity-75"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-2.5">
                      <AvatarInitials name={slot.emp?.name || slot.tag} size="sm" />
                      <div>
                        <p className="text-xs font-bold text-slate-900">
                          {slot.emp ? `${slot.emp.name} (${slot.emp.employeeCode})` : slot.tag}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Total Assigned: <strong>{slot.info?.totalAssigned ?? 0}</strong> •
                          Not-Taking:{" "}
                          <strong className="text-amber-700">
                            {slot.info?.notTakingCount ?? 0}
                          </strong>
                        </p>
                      </div>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                        slot.moving
                          ? "bg-[#EEF2FF] text-[#4C5CE5]"
                          : "bg-slate-200/70 text-slate-600"
                      }`}
                    >
                      {slot.moving
                        ? `${slot.info?.matchedCount ?? 0} matched`
                        : "Receiving only"}
                    </span>
                  </div>

                  {/* Quick breakdown chips */}
                  {slot.info && (
                    <div className="flex flex-wrap gap-1.5">
                      {ALL_STATUSES.filter((st) => (slot.info?.statusCounts[st] ?? 0) > 0).map(
                        (st) => {
                          const cnt = slot.info?.statusCounts[st] ?? 0;
                          const isSelected = selectedStatuses.includes(st);
                          return (
                            <button
                              key={st}
                              type="button"
                              onClick={() => {
                                setMode("rule");
                                toggleStatus(st);
                              }}
                              className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold border transition cursor-pointer ${
                                isSelected
                                  ? "bg-[#4C5CE5] border-[#4C5CE5] text-white"
                                  : "bg-white border-slate-200 text-slate-600 hover:border-indigo-300"
                              }`}
                            >
                              {st}: {cnt}
                            </button>
                          );
                        }
                      )}
                      {slot.info.totalAssigned === 0 && (
                        <span className="text-[11px] text-slate-400">
                          No leads currently assigned
                        </span>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Step 2: Mode Selector */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setMode("rule")}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
                  mode === "rule"
                    ? "bg-[#4C5CE5] text-white shadow-xs"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200/70"
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                By Status & Criteria (Smart)
              </button>
              <button
                type="button"
                onClick={() => setMode("bulk_count")}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
                  mode === "bulk_count"
                    ? "bg-[#4C5CE5] text-white shadow-xs"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200/70"
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                Bulk Count Only
              </button>
              <button
                type="button"
                onClick={() => setMode("manual")}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
                  mode === "manual"
                    ? "bg-[#4C5CE5] text-white shadow-xs"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200/70"
                }`}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                Pick Specific Leads
              </button>
            </div>

            {mode !== "manual" && (
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold text-slate-500">Pick Order:</span>
                <select
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value as SortOrder)}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700"
                >
                  <option value="oldest">Oldest First</option>
                  <option value="newest">Newest First</option>
                  <option value="least_calls">Least Calls First</option>
                  <option value="most_calls">Most Calls First</option>
                  <option value="random">Random Shuffle</option>
                </select>
              </div>
            )}
          </div>

          {/* Mode 1: Smart Status & Criteria Rule */}
          {mode === "rule" && (
            <div className="space-y-4 p-4 rounded-2xl bg-[#F8FAFF] border border-indigo-100">
              {/* Quick Status Presets */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <PhoneOff className="w-3.5 h-3.5 text-amber-600" />
                    1. Quick Criteria Presets (or toggle custom statuses below)
                  </span>
                  {breakdownLoading && (
                    <span className="text-[11px] text-slate-400">Refreshing counts...</span>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {STATUS_PRESETS.map((p) => {
                    const isExact =
                      p.statuses.length === selectedStatuses.length &&
                      p.statuses.every((s) => selectedStatuses.includes(s));
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => applyPreset(p.statuses)}
                        title={p.hint}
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
              </div>

              {/* Multi-Status Checkboxes */}
              <div>
                <p className="text-[11px] font-semibold text-slate-500 mb-1.5">
                  Lead Statuses Included (empty = all statuses):
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_STATUSES.map((st) => {
                    const active = selectedStatuses.includes(st);
                    const c1 = breakdown.emp1?.statusCounts[st] ?? 0;
                    const c2 = breakdown.emp2?.statusCounts[st] ?? 0;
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
                        {st}{" "}
                        <span className={active ? "text-indigo-100" : "text-slate-400"}>
                          ({c1}/{c2})
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Secondary Variable Filters */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Call Attempts Filter
                  </label>
                  <select
                    value={callFilter}
                    onChange={(e) => setCallFilter(e.target.value as CallFilter)}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-800"
                  >
                    <option value="any">Any Call Attempts</option>
                    <option value="untouched">0 Calls (Untouched Only)</option>
                    <option value="attempted_1_plus">1+ Call Attempts</option>
                    <option value="attempted_3_plus">3+ Call Attempts (Hard Not-Taking)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Optional City / Name / Phone Filter
                  </label>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={ruleSearch}
                      onChange={(e) => setRuleSearch(e.target.value)}
                      placeholder="e.g. Delhi, Mumbai, Personal..."
                      className="w-full pl-8 pr-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-800"
                    />
                  </div>
                </div>
              </div>

              {/* Quantity Selection per Moving Side */}
              <div className="pt-2 border-t border-indigo-100/80">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                  <span className="text-xs font-bold text-slate-800">
                    2. How Many Matching Leads to Move? (100, Custom N, or All)
                  </span>
                  {exchangeType === "swap" && emp1Matched > 0 && emp2Matched > 0 && (
                    <button
                      type="button"
                      onClick={handleEqualBalance}
                      className="px-2.5 py-1 rounded-lg bg-white border border-indigo-200 text-[11px] font-bold text-[#4C5CE5] hover:bg-indigo-50 cursor-pointer"
                    >
                      Match Equal Count ({Math.min(emp1Matched, emp2Matched)} each)
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {move1Enabled && (
                    <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-800">
                          {emp1Obj?.name || "Emp 1"} → {emp2Obj?.name || "Emp 2"}
                        </span>
                        <span className="text-[11px] font-bold text-[#4C5CE5]">
                          {emp1Matched} matched
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEmp1CountMode("all")}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                            emp1CountMode === "all"
                              ? "bg-[#4C5CE5] text-white"
                              : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          All Matching ({emp1Matched})
                        </button>
                        <button
                          type="button"
                          onClick={() => setEmp1CountMode("custom")}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                            emp1CountMode === "custom"
                              ? "bg-[#4C5CE5] text-white"
                              : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          Custom N
                        </button>
                        {emp1CountMode === "custom" && (
                          <input
                            type="number"
                            min={0}
                            max={emp1Matched || undefined}
                            value={emp1CustomCount}
                            onChange={(e) => setEmp1CustomCount(e.target.value)}
                            className="w-24 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-slate-900"
                          />
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {[25, 50, 100, 200, 500].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => {
                              setEmp1CountMode("custom");
                              setEmp1CustomCount(String(n));
                            }}
                            className="px-2 py-0.5 rounded bg-slate-100 hover:bg-indigo-50 text-[10px] font-semibold text-slate-600 cursor-pointer"
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {move2Enabled && (
                    <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-800">
                          {emp2Obj?.name || "Emp 2"} → {emp1Obj?.name || "Emp 1"}
                        </span>
                        <span className="text-[11px] font-bold text-violet-700">
                          {emp2Matched} matched
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEmp2CountMode("all")}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                            emp2CountMode === "all"
                              ? "bg-violet-600 text-white"
                              : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          All Matching ({emp2Matched})
                        </button>
                        <button
                          type="button"
                          onClick={() => setEmp2CountMode("custom")}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                            emp2CountMode === "custom"
                              ? "bg-violet-600 text-white"
                              : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          Custom N
                        </button>
                        {emp2CountMode === "custom" && (
                          <input
                            type="number"
                            min={0}
                            max={emp2Matched || undefined}
                            value={emp2CustomCount}
                            onChange={(e) => setEmp2CustomCount(e.target.value)}
                            className="w-24 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-slate-900"
                          />
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {[25, 50, 100, 200, 500].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => {
                              setEmp2CountMode("custom");
                              setEmp2CustomCount(String(n));
                            }}
                            className="px-2 py-0.5 rounded bg-slate-100 hover:bg-violet-50 text-[10px] font-semibold text-slate-600 cursor-pointer"
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Mode 2: Bulk Count Only */}
          {mode === "bulk_count" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-2xl bg-slate-50 border border-slate-200/80">
              {move1Enabled && (
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5">
                    Move from {emp1Obj?.name || "Employee 1"} →{" "}
                    {emp2Obj?.name || "Employee 2"} (max {breakdown.emp1?.totalAssigned ?? 0})
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={breakdown.emp1?.totalAssigned ?? undefined}
                    value={bulkCount1}
                    onChange={(e) => setBulkCount1(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-sm font-bold text-slate-900"
                  />
                </div>
              )}
              {move2Enabled && (
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5">
                    Move from {emp2Obj?.name || "Employee 2"} →{" "}
                    {emp1Obj?.name || "Employee 1"} (max {breakdown.emp2?.totalAssigned ?? 0})
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={breakdown.emp2?.totalAssigned ?? undefined}
                    value={bulkCount2}
                    onChange={(e) => setBulkCount2(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-sm font-bold text-slate-900"
                  />
                </div>
              )}
            </div>
          )}

          {/* Mode 3: Manual Specific Selection */}
          {mode === "manual" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {move1Enabled && (
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200">
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-xs font-bold text-slate-800">
                      {emp1Obj?.name || "Emp 1"} → {emp2Obj?.name || "Emp 2"} (
                      {emp1Sel.length} selected)
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setEmp1Sel(
                          emp1Sel.length === emp1Leads.length
                            ? []
                            : emp1Leads.map((l) => l._id)
                        )
                      }
                      className="text-[11px] font-bold text-[#4C5CE5] cursor-pointer"
                    >
                      {emp1Sel.length === emp1Leads.length && emp1Leads.length > 0
                        ? "Clear All"
                        : `Select Visible (${emp1Leads.length})`}
                    </button>
                  </div>
                  <div className="flex gap-2 mb-2">
                    <input
                      value={emp1ManualSearch}
                      onChange={(e) => setEmp1ManualSearch(e.target.value)}
                      placeholder="Search name or phone..."
                      className="flex-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs"
                    />
                    <select
                      value={emp1ManualStatus}
                      onChange={(e) => setEmp1ManualStatus(e.target.value)}
                      className="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold"
                    >
                      <option value="all">All Status</option>
                      {ALL_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
                    {emp1Leads.length === 0 ? (
                      <p className="text-xs text-slate-400 text-center py-6">
                        No leads found for this filter.
                      </p>
                    ) : (
                      emp1Leads.map((c) => {
                        const checked = emp1Sel.includes(c._id);
                        return (
                          <button
                            key={c._id}
                            type="button"
                            onClick={() =>
                              setEmp1Sel((prev) =>
                                checked ? prev.filter((x) => x !== c._id) : [...prev, c._id]
                              )
                            }
                            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl border text-left text-xs cursor-pointer ${
                              checked
                                ? "bg-indigo-50 border-indigo-300 text-indigo-950"
                                : "bg-white border-slate-200 hover:bg-slate-50"
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              {checked ? (
                                <CheckSquare className="w-4 h-4 text-[#4C5CE5] shrink-0" />
                              ) : (
                                <Square className="w-4 h-4 text-slate-400 shrink-0" />
                              )}
                              <span className="truncate font-semibold">{c.name}</span>
                              <span className="text-slate-400 font-mono text-[11px]">
                                {c.phone}
                              </span>
                            </span>
                            <StatusBadge status={c.status} />
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {move2Enabled && (
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200">
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-xs font-bold text-slate-800">
                      {emp2Obj?.name || "Emp 2"} → {emp1Obj?.name || "Emp 1"} (
                      {emp2Sel.length} selected)
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setEmp2Sel(
                          emp2Sel.length === emp2Leads.length
                            ? []
                            : emp2Leads.map((l) => l._id)
                        )
                      }
                      className="text-[11px] font-bold text-violet-700 cursor-pointer"
                    >
                      {emp2Sel.length === emp2Leads.length && emp2Leads.length > 0
                        ? "Clear All"
                        : `Select Visible (${emp2Leads.length})`}
                    </button>
                  </div>
                  <div className="flex gap-2 mb-2">
                    <input
                      value={emp2ManualSearch}
                      onChange={(e) => setEmp2ManualSearch(e.target.value)}
                      placeholder="Search name or phone..."
                      className="flex-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs"
                    />
                    <select
                      value={emp2ManualStatus}
                      onChange={(e) => setEmp2ManualStatus(e.target.value)}
                      className="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold"
                    >
                      <option value="all">All Status</option>
                      {ALL_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
                    {emp2Leads.length === 0 ? (
                      <p className="text-xs text-slate-400 text-center py-6">
                        No leads found for this filter.
                      </p>
                    ) : (
                      emp2Leads.map((c) => {
                        const checked = emp2Sel.includes(c._id);
                        return (
                          <button
                            key={c._id}
                            type="button"
                            onClick={() =>
                              setEmp2Sel((prev) =>
                                checked ? prev.filter((x) => x !== c._id) : [...prev, c._id]
                              )
                            }
                            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl border text-left text-xs cursor-pointer ${
                              checked
                                ? "bg-violet-50 border-violet-300 text-violet-950"
                                : "bg-white border-slate-200 hover:bg-slate-50"
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              {checked ? (
                                <CheckSquare className="w-4 h-4 text-violet-600 shrink-0" />
                              ) : (
                                <Square className="w-4 h-4 text-slate-400 shrink-0" />
                              )}
                              <span className="truncate font-semibold">{c.name}</span>
                              <span className="text-slate-400 font-mono text-[11px]">
                                {c.phone}
                              </span>
                            </span>
                            <StatusBadge status={c.status} />
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Reason + Notes + Live Preview Banner */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-1">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Reason *
              </label>
              <input
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Not-taking calls redistribution"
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
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Optional Note
              </label>
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional internal audit note..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900"
              />
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-gradient-to-r from-[#EEF2FF] to-[#F5F3FF] border border-indigo-200/70 flex flex-wrap items-center justify-between gap-4">
            <div className="text-xs text-slate-800 space-y-0.5">
              <p className="font-bold text-[#141b2d]">
                Live Preview:{" "}
                {move1Enabled && (
                  <span className="text-[#4C5CE5]">
                    {plannedMove1.toLocaleString()} leads ({emp1Obj?.name || "Emp 1"} →{" "}
                    {emp2Obj?.name || "Emp 2"})
                  </span>
                )}
                {move1Enabled && move2Enabled && "  ↔  "}
                {move2Enabled && (
                  <span className="text-violet-700">
                    {plannedMove2.toLocaleString()} leads ({emp2Obj?.name || "Emp 2"} →{" "}
                    {emp1Obj?.name || "Emp 1"})
                  </span>
                )}
              </p>
              <p className="text-[11px] text-slate-500">
                {mode === "rule" && selectedStatuses.length > 0
                  ? `Criteria: ${selectedStatuses.join(", ")}`
                  : mode === "rule"
                    ? "Criteria: All Statuses"
                    : mode === "bulk_count"
                      ? "Bulk count selection"
                      : "Manually selected leads"}{" "}
                • Calling logs, recordings & remarks stay intact • Reversible anytime
              </p>
            </div>

            <button
              type="submit"
              disabled={submitting || (plannedMove1 === 0 && plannedMove2 === 0)}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#4C5CE5] to-violet-600 hover:from-[#3d4cd4] hover:to-violet-700 text-white text-xs font-bold shadow-sm disabled:opacity-50 cursor-pointer transition"
            >
              {exchangeType === "swap" ? (
                <ArrowRightLeft className="w-4 h-4" />
              ) : (
                <ArrowRight className="w-4 h-4" />
              )}
              {submitting
                ? "Executing..."
                : exchangeType === "swap"
                  ? "Execute Swap Exchange"
                  : "Execute One-Way Transfer"}
            </button>
          </div>
        </form>
      </SurfaceCard>

      {/* Audit Log with Filters & Pagination */}
      <SurfaceCard className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-sm font-bold text-[#141b2d]">
              Swap & Redistribution Audit Log
            </h2>
            <p className="text-xs text-slate-500">
              {logTotalCount.toLocaleString()} records • Reverse any completed entry to restore owners
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                value={logSearch}
                onChange={(e) => {
                  setLogSearch(e.target.value);
                  setLogPage(1);
                }}
                placeholder="Search reason or employee..."
                className="pl-8 pr-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 w-48"
              />
            </div>

            <select
              value={logEmpFilter}
              onChange={(e) => {
                setLogEmpFilter(e.target.value);
                setLogPage(1);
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
              value={logStatus}
              onChange={(e) => {
                setLogStatus(e.target.value);
                setLogPage(1);
              }}
              className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700"
            >
              <option value="all">All Statuses</option>
              <option value="completed">Completed</option>
              <option value="reversed">Reversed</option>
            </select>

            <div className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={logDatePreset}
                onChange={(e) => {
                  setLogDatePreset(e.target.value);
                  setLogPage(1);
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

        <div className="space-y-2.5">
          {logLoading ? (
            <div className="py-12 text-center text-xs text-slate-400">
              Loading exchange audit log...
            </div>
          ) : swaps.length === 0 ? (
            <EmptyState
              icon={RefreshCw}
              title="No exchange logs found"
              description="Execute a rule-based or manual swap above, or adjust your audit filters."
            />
          ) : (
            swaps.map((s) => {
              const isOneWay12 = s.emp1ToEmp2Count > 0 && s.emp2ToEmp1Count === 0;
              const isOneWay21 = s.emp2ToEmp1Count > 0 && s.emp1ToEmp2Count === 0;
              return (
                <div
                  key={s._id}
                  className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200/70 flex flex-wrap items-center justify-between gap-3 hover:border-indigo-200 transition"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                          isOneWay12 || isOneWay21
                            ? "bg-sky-100 text-sky-800"
                            : "bg-indigo-100 text-indigo-800"
                        }`}
                      >
                        {isOneWay12 || isOneWay21 ? "1-Way Move" : "Swap ↔"}
                      </span>
                      <p className="text-sm font-bold text-slate-900">
                        {isOneWay12 ? (
                          <>
                            {s.employee1Id?.name || "Emp 1"} →{" "}
                            {s.employee2Id?.name || "Emp 2"} ({s.emp1ToEmp2Count} leads)
                          </>
                        ) : isOneWay21 ? (
                          <>
                            {s.employee2Id?.name || "Emp 2"} →{" "}
                            {s.employee1Id?.name || "Emp 1"} ({s.emp2ToEmp1Count} leads)
                          </>
                        ) : (
                          <>
                            {s.employee1Id?.name || "Emp 1"} ({s.emp1ToEmp2Count}) ↔{" "}
                            {s.employee2Id?.name || "Emp 2"} ({s.emp2ToEmp1Count})
                          </>
                        )}
                      </p>
                    </div>
                    <p className="text-xs text-slate-600">
                      {s.reason}
                      {s.notes ? ` • ${s.notes}` : ""}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {formatDateTime(s.swappedAt)}
                      {s.initiatedBy?.name ? ` • By ${s.initiatedBy.name}` : ""}
                      {s.status === "reversed" && s.reversedAt
                        ? ` • Reversed ${formatDateTime(s.reversedAt)}`
                        : ""}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <StatusBadge status={s.status} />
                    {s.status === "completed" && (
                      <button
                        type="button"
                        onClick={() => reverseSwap(s._id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-amber-50 hover:border-amber-300 hover:text-amber-800 cursor-pointer transition"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reverse
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Pagination Footer */}
        <div className="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <span>
              Showing <strong>{startRow}</strong>–<strong>{endRow}</strong> of{" "}
              <strong>{logTotalCount.toLocaleString()}</strong>
            </span>
            <select
              value={logLimit}
              onChange={(e) => {
                setLogLimit(Number(e.target.value));
                setLogPage(1);
              }}
              className="px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold"
            >
              {[10, 15, 25, 50].map((n) => (
                <option key={n} value={n}>
                  {n} / page
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={logPage <= 1}
              onClick={() => setLogPage(1)}
              className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"
            >
              <ChevronsLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={logPage <= 1}
              onClick={() => setLogPage((p) => Math.max(1, p - 1))}
              className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-3 font-semibold text-slate-700">
              Page {logPage} of {logTotalPages}
            </span>
            <button
              type="button"
              disabled={logPage >= logTotalPages}
              onClick={() => setLogPage((p) => Math.min(logTotalPages, p + 1))}
              className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={logPage >= logTotalPages}
              onClick={() => setLogPage(logTotalPages)}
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
