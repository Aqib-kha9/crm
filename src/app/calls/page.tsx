"use client";

import React, { useEffect, useState, useCallback, useMemo } from "react";
import Link from "next/link";
import {
  PhoneCall,
  Phone,
  CheckCircle2,
  Trash2,
  Edit3,
  Clock,
  Search,
  Calendar,
  CalendarDays,
  List,
  Download,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ThumbsUp,
  Timer,
  ClipboardCheck,
  Check,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { Modal } from "@/components/Modal";
import { AvatarInitials, EmptyState, SurfaceCard } from "@/components/UiPrimitives";
import { useAuth } from "@/components/AuthProvider";
import {
  api,
  formatCurrencyINR,
  formatDateTime,
  exportToCsv,
} from "@/lib/client-api";

interface CallRow {
  _id: string;
  candidateId?: {
    _id: string;
    name: string;
    phone: string;
    city?: string;
    status: string;
    productType?: string;
    requestedAmount?: number;
  };
  employeeId?: { _id: string; name: string; employeeCode: string };
  callStatus: string;
  productType?: string;
  requestedAmount?: number;
  remarks: string;
  durationSeconds: number;
  callStartedAt: string;
  followUpDate?: string | null;
  followUpNotes?: string;
  followUpCompleted: boolean;
}

interface EmployeeOption {
  _id: string;
  name: string;
  employeeCode: string;
  isActive: boolean;
}

const CALL_OUTCOMES = [
  "Received",
  "Not Received",
  "Busy",
  "Switched Off",
  "Call Back",
  "Interested",
  "Not Interested",
  "Other",
];

function getIstDateKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Unknown";
  return new Date(d.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
}

function formatDateGroupHeader(dateKey: string): string {
  const now = new Date();
  const todayKey = new Date(now.getTime() + 330 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const yestKey = new Date(now.getTime() - 86400000 + 330 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  const d = new Date(`${dateKey}T00:00:00Z`);
  const formatted = Number.isNaN(d.getTime())
    ? dateKey
    : d.toLocaleDateString("en-IN", {
        weekday: "short",
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      });

  if (dateKey === todayKey) return `Today — ${formatted}`;
  if (dateKey === yestKey) return `Yesterday — ${formatted}`;
  return formatted;
}

function formatTalkDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${rem}s`;
  return `${rem}s`;
}

function getVisiblePageNumbers(current: number, total: number): Array<number | "..."> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: Array<number | "..."> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);
  if (left > 2) pages.push("...");
  for (let p = left; p <= right; p++) pages.push(p);
  if (right < total - 1) pages.push("...");
  pages.push(total);
  return pages;
}

export default function CallsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";

  const [calls, setCalls] = useState<CallRow[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [loading, setLoading] = useState(true);

  const [stats, setStats] = useState({
    totalMatchingCalls: 0,
    totalDurationSeconds: 0,
    interestedCount: 0,
    connectedCount: 0,
    todayCallsCount: 0,
    pendingFollowUpsCount: 0,
  });

  // Queue modes & Date-wise view
  const [queueTab, setQueueTab] = useState<"all" | "pending_followups" | "due_today">(
    "all"
  );
  const [groupByDate, setGroupByDate] = useState(true);

  // Filters & Pagination
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[]>([]);
  const [datePreset, setDatePreset] = useState<
    "" | "today" | "yesterday" | "last7days" | "thisMonth"
  >("");
  const [exactDate, setExactDate] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [sortBy, setSortBy] = useState("newest");

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [jumpPageInput, setJumpPageInput] = useState("");
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  // Edit modal
  const [editing, setEditing] = useState<CallRow | null>(null);
  const [editError, setEditError] = useState("");
  const [editForm, setEditForm] = useState({
    callStatus: "Received",
    productType: "",
    requestedAmount: "",
    remarks: "",
    durationSeconds: "0",
    followUpDate: "",
    followUpNotes: "",
  });

  // Debounce search
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const loadCalls = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        limit: String(pageSize),
        sortBy,
        includeStats: "true",
      });
      if (queueTab === "pending_followups") qs.set("followUpsOnly", "true");
      if (queueTab === "due_today") qs.set("followUpDueToday", "true");
      if (statusFilter) qs.set("callStatus", statusFilter);
      if (selectedEmployeeIds.length > 0) {
        qs.set("employeeIds", selectedEmployeeIds.join(","));
      }
      if (search) qs.set("search", search);
      if (exactDate) {
        qs.set("dateKey", exactDate);
      } else if (datePreset) {
        qs.set("datePreset", datePreset);
      } else {
        if (fromDate) qs.set("fromDate", fromDate);
        if (toDate) qs.set("toDate", toDate);
      }

      const res = await api.get<{
        calls: CallRow[];
        pagination: { total: number; totalPages: number };
        employees?: EmployeeOption[];
        stats?: typeof stats;
      }>(`/api/calls?${qs.toString()}`);

      setCalls(res.calls);
      setTotalPages(res.pagination.totalPages);
      setTotalCount(res.pagination.total);
      if (res.employees?.length) setEmployees(res.employees);
      if (res.stats) setStats(res.stats);
    } finally {
      setLoading(false);
    }
  }, [
    page,
    pageSize,
    sortBy,
    queueTab,
    statusFilter,
    selectedEmployeeIds,
    search,
    exactDate,
    datePreset,
    fromDate,
    toDate,
  ]);

  useEffect(() => {
    loadCalls();
  }, [loadCalls]);

  const hasAnyFilter = Boolean(
    search ||
      statusFilter ||
      selectedEmployeeIds.length > 0 ||
      datePreset ||
      exactDate ||
      fromDate ||
      toDate ||
      queueTab !== "all"
  );

  const resetAllFilters = () => {
    setQueueTab("all");
    setSearchInput("");
    setSearch("");
    setStatusFilter("");
    setSelectedEmployeeIds([]);
    setDatePreset("");
    setExactDate("");
    setFromDate("");
    setToDate("");
    setSortBy("newest");
    setPage(1);
  };

  const groupedByDateList = useMemo(() => {
    const groups: Array<{
      dateKey: string;
      label: string;
      items: CallRow[];
      totalSeconds: number;
      interestedCount: number;
    }> = [];
    const map = new Map<string, number>();

    calls.forEach((c) => {
      const dk = getIstDateKey(c.callStartedAt);
      let idx = map.get(dk);
      if (idx === undefined) {
        idx = groups.length;
        map.set(dk, idx);
        groups.push({
          dateKey: dk,
          label: formatDateGroupHeader(dk),
          items: [],
          totalSeconds: 0,
          interestedCount: 0,
        });
      }
      groups[idx].items.push(c);
      groups[idx].totalSeconds += c.durationSeconds || 0;
      if (c.callStatus === "Interested") groups[idx].interestedCount += 1;
    });
    return groups;
  }, [calls]);

  const markFollowUpDone = async (id: string) => {
    await api.patch(`/api/calls/${id}`, { followUpCompleted: true });
    loadCalls();
  };

  const deleteCall = async (id: string) => {
    if (!confirm("Delete this call log?")) return;
    await api.delete(`/api/calls/${id}`);
    loadCalls();
  };

  const openEditModal = (c: CallRow) => {
    setEditing(c);
    setEditError("");
    let localDt = "";
    if (c.followUpDate) {
      const d = new Date(c.followUpDate);
      localDt = new Date(d.getTime() - d.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16);
    }
    const prod = c.productType || c.candidateId?.productType || "";
    const amt = c.requestedAmount || c.candidateId?.requestedAmount || 0;
    setEditForm({
      callStatus: c.callStatus,
      productType: prod,
      requestedAmount: amt > 0 ? String(amt) : "",
      remarks: c.remarks || "",
      durationSeconds: String(c.durationSeconds || 0),
      followUpDate: localDt,
      followUpNotes: c.followUpNotes || "",
    });
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setEditError("");
    try {
      const parsedVal = Number(
        String(editForm.requestedAmount || "").replace(/[^0-9.]/g, "")
      );
      await api.patch(`/api/calls/${editing._id}`, {
        callStatus: editForm.callStatus,
        ...(editForm.productType.trim()
          ? { productType: editForm.productType.trim() }
          : {}),
        ...(Number.isFinite(parsedVal) && parsedVal > 0
          ? { requestedAmount: parsedVal }
          : {}),
        remarks: editForm.remarks,
        durationSeconds: Number(editForm.durationSeconds || 0),
        followUpDate: editForm.followUpDate
          ? new Date(editForm.followUpDate).toISOString()
          : null,
        followUpNotes: editForm.followUpNotes,
      });
      setEditing(null);
      loadCalls();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Failed to update call");
    }
  };

  const exportCurrentPageCsv = () => {
    if (calls.length === 0) return;
    exportToCsv(
      `call_logs_page_${page}.csv`,
      calls.map((c) => ({
        Candidate: c.candidateId?.name || "",
        Phone: c.candidateId?.phone || "",
        Location: c.candidateId?.city || "",
        Agent: c.employeeId?.name || "",
        CallTime: formatDateTime(c.callStartedAt),
        Outcome: c.callStatus,
        DurationSec: c.durationSeconds,
        Product: c.productType || c.candidateId?.productType || "",
        ValueINR: c.requestedAmount || c.candidateId?.requestedAmount || 0,
        Remarks: c.remarks || "",
        FollowUpDate: c.followUpDate ? formatDateTime(c.followUpDate) : "",
        FollowUpNote: c.followUpNotes || "",
      }))
    );
  };

  const handleJumpPage = (e: React.FormEvent) => {
    e.preventDefault();
    const target = Number(jumpPageInput);
    if (!Number.isFinite(target) || target < 1 || target > totalPages) return;
    setPage(Math.floor(target));
    setJumpPageInput("");
  };

  const startRow = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const endRow = Math.min(totalCount, page * pageSize);

  const renderCallRow = (c: CallRow) => {
    const product = c.productType || c.candidateId?.productType || "";
    const amount = c.requestedAmount || c.candidateId?.requestedAmount || 0;
    const isOverdue =
      c.followUpDate &&
      !c.followUpCompleted &&
      new Date(c.followUpDate).getTime() < Date.now();

    return (
      <tr key={c._id} className="hover:bg-indigo-50/30 transition">
        <td className="py-3.5 px-5">
          <div className="flex items-center gap-3">
            <AvatarInitials name={c.candidateId?.name || "Lead"} size="sm" />
            <div>
              {c.candidateId ? (
                <Link
                  href={`/candidates/${c.candidateId._id}`}
                  className="font-bold text-slate-900 hover:text-[#4C5CE5] text-xs"
                >
                  {c.candidateId.name}
                </Link>
              ) : (
                <span className="font-bold text-slate-500 text-xs">
                  Candidate
                </span>
              )}
              <p className="text-[11px] text-slate-500 font-mono">
                {c.candidateId?.phone}
                {c.candidateId?.city ? ` • ${c.candidateId.city}` : ""}
              </p>
            </div>
          </div>
        </td>
        <td className="py-3.5 px-4 text-xs">
          {product || amount > 0 ? (
            <>
              <p className="font-semibold text-slate-800">
                {product || "Discussed"}
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums">
                {formatCurrencyINR(amount)}
              </p>
            </>
          ) : (
            <span className="text-slate-400 text-[11px]">—</span>
          )}
        </td>
        <td className="py-3.5 px-4 text-xs">
          <p className="font-semibold text-slate-800">{c.employeeId?.name}</p>
          <p className="text-[11px] text-slate-400">
            {formatDateTime(c.callStartedAt)}
          </p>
        </td>
        <td className="py-3.5 px-4">
          <StatusBadge status={c.callStatus} />
        </td>
        <td className="py-3.5 px-4 text-xs font-bold tabular-nums text-slate-700">
          {formatTalkDuration(c.durationSeconds)}
        </td>
        <td className="py-3.5 px-4 text-xs text-slate-700 max-w-xs">
          <p className="line-clamp-2">{c.remarks || "—"}</p>
        </td>
        <td className="py-3.5 px-4 text-xs">
          {c.followUpDate ? (
            <div>
              <p
                className={
                  c.followUpCompleted
                    ? "line-through text-slate-400"
                    : isOverdue
                      ? "text-rose-600 font-bold"
                      : "text-[#4C5CE5] font-bold"
                }
              >
                {formatDateTime(c.followUpDate)}
              </p>
              {c.followUpNotes && (
                <p className="text-[11px] text-slate-500">{c.followUpNotes}</p>
              )}
            </div>
          ) : (
            <span className="text-slate-400">—</span>
          )}
        </td>
        <td className="py-3.5 px-5">
          <div className="flex justify-end gap-1.5">
            {c.candidateId?.phone && (
              <a
                href={`tel:${c.candidateId.phone}`}
                title="Dial Candidate"
                className="p-2 rounded-xl bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
              >
                <Phone className="w-3.5 h-3.5" />
              </a>
            )}
            {c.followUpDate && !c.followUpCompleted && (
              <button
                onClick={() => markFollowUpDone(c._id)}
                title="Mark Follow-up Done"
                className="p-2 rounded-xl bg-indigo-50 text-[#4C5CE5] hover:bg-indigo-100 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              onClick={() => openEditModal(c)}
              title="Edit Call Log"
              className="p-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => deleteCall(c._id)}
              title="Delete Call Log"
              className="p-2 rounded-xl bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </td>
      </tr>
    );
  };

  return (
    <AppShell
      title="Calling & Follow-up Queue"
      subtitle={`${totalCount.toLocaleString()} call records • Date-wise tracking, outcome filters & pagination`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <Link
              href={
                selectedEmployeeIds.length > 0
                  ? `/employees/activity?employees=${selectedEmployeeIds.join(",")}`
                  : "/employees/activity"
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#4C5CE5] hover:bg-[#3e4ed6] text-white text-xs font-semibold shadow-sm transition"
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              Meeting Activity View
            </Link>
          )}
          <button
            type="button"
            onClick={exportCurrentPageCsv}
            disabled={calls.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white hover:bg-[#EEF2FF] text-[#4C5CE5] text-xs font-semibold shadow-2xs disabled:opacity-50 cursor-pointer transition"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      }
    >
      {/* Top Interactive KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <div className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)]">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Matching Call Logs</span>
            <PhoneCall className="w-4 h-4 text-[#4C5CE5]" />
          </div>
          <p className="text-2xl font-bold text-[#141b2d] mt-1.5 tabular-nums">
            {stats.totalMatchingCalls.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1">
            <Timer className="w-3 h-3" />
            Talk time: {formatTalkDuration(stats.totalDurationSeconds)}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setExactDate("");
            setFromDate("");
            setToDate("");
            setDatePreset(datePreset === "today" ? "" : "today");
            setPage(1);
          }}
          className={`text-left p-4 rounded-[22px] bg-white border transition cursor-pointer shadow-[0_2px_12px_rgba(20,27,45,0.03)] ${
            datePreset === "today"
              ? "border-[#4C5CE5] ring-2 ring-[#4C5CE5]/15"
              : "border-transparent hover:border-slate-200"
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Today&apos;s Calls</span>
            <Calendar className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold text-emerald-600 mt-1.5 tabular-nums">
            {stats.todayCallsCount.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Click to filter today
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setQueueTab(
              queueTab === "pending_followups" ? "all" : "pending_followups"
            );
            setPage(1);
          }}
          className={`text-left p-4 rounded-[22px] bg-white border transition cursor-pointer shadow-[0_2px_12px_rgba(20,27,45,0.03)] ${
            queueTab === "pending_followups"
              ? "border-amber-400 ring-2 ring-amber-400/20"
              : "border-transparent hover:border-slate-200"
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Pending Follow-ups</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-bold text-amber-600 mt-1.5 tabular-nums">
            {stats.pendingFollowUpsCount.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Scheduled callbacks
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setStatusFilter(statusFilter === "Interested" ? "" : "Interested");
            setPage(1);
          }}
          className={`text-left p-4 rounded-[22px] bg-white border transition cursor-pointer shadow-[0_2px_12px_rgba(20,27,45,0.03)] ${
            statusFilter === "Interested"
              ? "border-indigo-500 ring-2 ring-indigo-500/20"
              : "border-transparent hover:border-slate-200"
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Interested Outcomes</span>
            <ThumbsUp className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="text-2xl font-bold text-[#4C5CE5] mt-1.5 tabular-nums">
            {stats.interestedCount.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            In current filter view
          </p>
        </button>
      </div>

      {/* Queue Mode + Date-Wise Grouping Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="inline-flex p-1 rounded-full bg-white shadow-2xs">
          {[
            { key: "all", label: "All Call Logs" },
            { key: "pending_followups", label: "Pending Follow-ups" },
            { key: "due_today", label: "Due Today Callbacks" },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setQueueTab(tab.key as typeof queueTab);
                setPage(1);
              }}
              className={`px-4 py-2 rounded-full text-xs font-semibold transition cursor-pointer ${
                queueTab === tab.key
                  ? "bg-[#E8ECFD] text-[#4C5CE5]"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="inline-flex p-1 rounded-full bg-white shadow-2xs">
          <button
            type="button"
            onClick={() => setGroupByDate(true)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition ${
              groupByDate
                ? "bg-[#4C5CE5] text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <CalendarDays className="w-3.5 h-3.5" />
            Date-Wise View
          </button>
          <button
            type="button"
            onClick={() => setGroupByDate(false)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition ${
              !groupByDate
                ? "bg-[#4C5CE5] text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <List className="w-3.5 h-3.5" />
            Table View
          </button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <SurfaceCard className="p-4 mb-5 space-y-3">
        {/* 1-Click Date Presets */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mr-1">
              Quick Date:
            </span>
            {[
              { key: "", label: "All Dates" },
              { key: "today", label: "Today" },
              { key: "yesterday", label: "Yesterday" },
              { key: "last7days", label: "Last 7 Days" },
              { key: "thisMonth", label: "This Month" },
            ].map((p) => {
              const active = !exactDate && !fromDate && !toDate && datePreset === p.key;
              return (
                <button
                  key={p.key || "all"}
                  type="button"
                  onClick={() => {
                    setExactDate("");
                    setFromDate("");
                    setToDate("");
                    setDatePreset(p.key as typeof datePreset);
                    setPage(1);
                  }}
                  className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer transition ${
                    active
                      ? "bg-[#4C5CE5] text-white"
                      : "bg-slate-100 text-slate-700 hover:bg-[#EEF2FF]"
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-400 font-semibold">Rows:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="px-2.5 py-1 rounded-xl border border-slate-200 bg-white text-xs font-semibold"
            >
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
              <option value={250}>250</option>
            </select>
          </div>
        </div>

        {/* Main Filter Inputs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search candidate, mobile, remarks..."
              className="w-full pl-10 pr-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 transition"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-slate-50/50 focus:bg-white"
          >
            <option value="">All Call Outcomes</option>
            {CALL_OUTCOMES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <input
            type="date"
            title="Filter by Exact Date"
            value={exactDate}
            onChange={(e) => {
              setExactDate(e.target.value);
              setDatePreset("");
              setFromDate("");
              setToDate("");
              setPage(1);
            }}
            className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-slate-50/50 focus:bg-white"
          />

          <select
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-slate-50/50 focus:bg-white"
          >
            <option value="newest">Sort: Newest Calls</option>
            <option value="oldest">Sort: Oldest Calls</option>
            <option value="duration">Sort: Longest Duration</option>
            <option value="followup">Sort: Nearest Follow-up</option>
          </select>
        </div>

        {/* Multi-Employee Picker Chips (Pick 1, 2, or Any Team Members) */}
        {isAdmin && employees.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mr-1">
              Employees (Pick 1+):
            </span>
            <button
              type="button"
              onClick={() => {
                setSelectedEmployeeIds([]);
                setPage(1);
              }}
              className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer transition ${
                selectedEmployeeIds.length === 0
                  ? "bg-[#4C5CE5] text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-[#EEF2FF]"
              }`}
            >
              All ({employees.length})
            </button>
            {employees.map((emp) => {
              const selected = selectedEmployeeIds.includes(emp._id);
              return (
                <button
                  key={emp._id}
                  type="button"
                  onClick={() => {
                    setSelectedEmployeeIds((prev) =>
                      prev.includes(emp._id)
                        ? prev.filter((id) => id !== emp._id)
                        : [...prev, emp._id]
                    );
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold cursor-pointer transition ${
                    selected
                      ? "bg-[#4C5CE5] text-white"
                      : "bg-slate-100 text-slate-700 hover:bg-[#EEF2FF]"
                  }`}
                >
                  {selected && <Check className="w-3 h-3" />}
                  {emp.name}
                </button>
              );
            })}
          </div>
        )}

        {/* Custom Range & Reset */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-500 font-semibold">Custom Range:</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setExactDate("");
                setDatePreset("");
                setPage(1);
              }}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50/50 text-xs"
            />
            <span className="text-slate-400">to</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setExactDate("");
                setDatePreset("");
                setPage(1);
              }}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50/50 text-xs"
            />
          </div>

          {hasAnyFilter && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Reset All Filters
            </button>
          )}
        </div>
      </SurfaceCard>

      {/* Main Content (Date-Wise Grouped OR Flat Table) */}
      <SurfaceCard className="overflow-hidden">
        {loading ? (
          <div className="py-14 text-center text-slate-400 text-xs">
            Loading calling & follow-up queue...
          </div>
        ) : calls.length === 0 ? (
          <EmptyState
            icon={PhoneCall}
            title="No call logs found"
            description={
              hasAnyFilter
                ? "Try clearing your active date, agent, or outcome filters."
                : "Log calls from Candidates or the Flutter mobile dialer."
            }
            action={
              hasAnyFilter ? (
                <button
                  onClick={resetAllFilters}
                  className="px-4 py-2 rounded-full bg-[#4C5CE5] text-white text-xs font-bold cursor-pointer"
                >
                  Reset Filters
                </button>
              ) : undefined
            }
          />
        ) : groupByDate ? (
          <div className="divide-y divide-slate-200">
            {groupedByDateList.map((group) => (
              <div key={group.dateKey}>
                <div className="px-5 py-2.5 bg-[#F4F7FD] border-b border-slate-200/70 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CalendarDays className="w-4 h-4 text-[#4C5CE5]" />
                    <span className="text-xs font-bold text-[#141b2d]">
                      {group.label}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-slate-600">
                    <span className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200">
                      {group.items.length} calls
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200">
                      {formatTalkDuration(group.totalSeconds)} talk time
                    </span>
                    {group.interestedCount > 0 && (
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                        {group.interestedCount} interested
                      </span>
                    )}
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50/70 text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-100">
                      <tr>
                        <th className="py-2.5 px-5">Candidate</th>
                        <th className="py-2.5 px-4">Product & Value</th>
                        <th className="py-2.5 px-4">Agent & Time</th>
                        <th className="py-2.5 px-4">Outcome</th>
                        <th className="py-2.5 px-4">Duration</th>
                        <th className="py-2.5 px-4">Remarks</th>
                        <th className="py-2.5 px-4">Follow-up</th>
                        <th className="py-2.5 px-5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {group.items.map(renderCallRow)}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50/90 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200/80">
                <tr>
                  <th className="py-3.5 px-5">Candidate</th>
                  <th className="py-3.5 px-4">Product & Value</th>
                  <th className="py-3.5 px-4">Agent & Time</th>
                  <th className="py-3.5 px-4">Outcome</th>
                  <th className="py-3.5 px-4">Duration</th>
                  <th className="py-3.5 px-4">Remarks</th>
                  <th className="py-3.5 px-4">Follow-up</th>
                  <th className="py-3.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {calls.map(renderCallRow)}
              </tbody>
            </table>
          </div>
        )}

        {/* Production Pagination Bar */}
        <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/40 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
          <span>
            Showing{" "}
            <strong>
              {startRow.toLocaleString()}–{endRow.toLocaleString()}
            </strong>{" "}
            of <strong>{totalCount.toLocaleString()}</strong> calls (Page{" "}
            <strong>{page.toLocaleString()}</strong> of{" "}
            <strong>{totalPages.toLocaleString()}</strong>)
          </span>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              <button
                disabled={page <= 1}
                onClick={() => setPage(1)}
                title="First Page"
                className="p-1.5 rounded-xl border border-slate-200 bg-white disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
              >
                <ChevronsLeft className="w-4 h-4" />
              </button>
              <button
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                title="Previous Page"
                className="p-1.5 rounded-xl border border-slate-200 bg-white disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              {getVisiblePageNumbers(page, totalPages).map((item, idx) =>
                item === "..." ? (
                  <span key={`dots-${idx}`} className="px-1.5 text-slate-400">
                    ...
                  </span>
                ) : (
                  <button
                    key={item}
                    onClick={() => setPage(item)}
                    className={`min-w-8 h-8 px-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                      page === item
                        ? "bg-[#4C5CE5] text-white shadow-xs"
                        : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {item}
                  </button>
                )
              )}

              <button
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                title="Next Page"
                className="p-1.5 rounded-xl border border-slate-200 bg-white disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                disabled={page >= totalPages}
                onClick={() => setPage(totalPages)}
                title="Last Page"
                className="p-1.5 rounded-xl border border-slate-200 bg-white disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
              >
                <ChevronsRight className="w-4 h-4" />
              </button>
            </div>

            {totalPages > 5 && (
              <form onSubmit={handleJumpPage} className="flex items-center gap-1">
                <input
                  type="number"
                  min={1}
                  max={totalPages}
                  value={jumpPageInput}
                  onChange={(e) => setJumpPageInput(e.target.value)}
                  placeholder="Page #"
                  className="w-16 px-2 py-1 rounded-xl border border-slate-200 bg-white text-xs text-center"
                />
                <button
                  type="submit"
                  className="px-2.5 py-1 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 font-semibold text-xs cursor-pointer"
                >
                  Go
                </button>
              </form>
            )}
          </div>
        </div>
      </SurfaceCard>

      {/* Edit Call Log Modal */}
      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={`Edit Call Log — ${editing?.candidateId?.name || ""}`}
      >
        {editError && (
          <div className="mb-3 p-3 rounded-xl bg-[#FDECEC] text-[#D93025] text-xs font-semibold">
            {editError}
          </div>
        )}
        <form onSubmit={saveEdit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Call Outcome
              </label>
              <select
                value={editForm.callStatus}
                onChange={(e) =>
                  setEditForm({ ...editForm, callStatus: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
              >
                {CALL_OUTCOMES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Duration (Seconds)
              </label>
              <input
                type="number"
                min={0}
                value={editForm.durationSeconds}
                onChange={(e) =>
                  setEditForm({ ...editForm, durationSeconds: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>
          </div>

          <div className="p-3 rounded-2xl bg-[#F8FAFE] border border-slate-200/80 space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Product / Loan Type
                </label>
                <input
                  value={editForm.productType}
                  onChange={(e) =>
                    setEditForm({ ...editForm, productType: e.target.value })
                  }
                  placeholder="e.g. Personal Loan"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Value / Loan Amount (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  value={editForm.requestedAmount}
                  onChange={(e) =>
                    setEditForm({
                      ...editForm,
                      requestedAmount: e.target.value,
                    })
                  }
                  placeholder="e.g. 250000"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                "Personal Loan",
                "Business Loan",
                "Home Loan",
                "Loan Against Property",
                "Car Loan",
                "Credit Card",
              ].map((prod) => (
                <button
                  key={prod}
                  type="button"
                  onClick={() =>
                    setEditForm({ ...editForm, productType: prod })
                  }
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition ${
                    editForm.productType === prod
                      ? "bg-[#4C5CE5] text-white"
                      : "bg-white border border-slate-200 text-slate-600 hover:bg-[#EEF2FF]"
                  }`}
                >
                  {prod}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Remarks
            </label>
            <textarea
              rows={3}
              value={editForm.remarks}
              onChange={(e) =>
                setEditForm({ ...editForm, remarks: e.target.value })
              }
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Follow-up Date & Time
              </label>
              <input
                type="datetime-local"
                value={editForm.followUpDate}
                onChange={(e) =>
                  setEditForm({ ...editForm, followUpDate: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Follow-up Note
              </label>
              <input
                value={editForm.followUpNotes}
                onChange={(e) =>
                  setEditForm({ ...editForm, followUpNotes: e.target.value })
                }
                placeholder="e.g. Send documents checklist"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="px-4 py-2 rounded-full border border-slate-200 text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-full bg-[#4C5CE5] text-white text-xs font-bold cursor-pointer"
            >
              Update Call Log
            </button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
