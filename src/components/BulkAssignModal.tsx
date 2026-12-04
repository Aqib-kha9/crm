"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Users,
  Shuffle,
  UserMinus,
  CheckCircle2,
  Percent,
  UserCheck,
  Sparkles,
} from "lucide-react";
import { Modal } from "@/components/Modal";
import { api } from "@/lib/client-api";

export interface BulkEmployeeItem {
  _id: string;
  name: string;
  employeeCode: string;
  isActive: boolean;
  leadCount?: number;
}

export interface BulkBatchOption {
  _id: string;
  batchName: string;
  insertedCount: number;
}

export interface ActiveFilterSnapshot {
  search?: string;
  status?: string;
  assignedTo?: string;
  monthKey?: string;
  dateKey?: string;
  uploadBatchId?: string;
}

interface BulkAssignModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  employees: BulkEmployeeItem[];
  batches: BulkBatchOption[];
  selectedCandidateIds: string[];
  unassignedCount: number;
  filteredTotal: number;
  activeFilter: ActiveFilterSnapshot;
  initialBatchId?: string;
}

const LEAD_STATUS_FILTERS = [
  { label: "Any Status", value: "" },
  { label: "New (Untouched)", value: "New" },
  { label: "Not Received", value: "Not Received" },
  { label: "Call Back", value: "Call Back" },
  { label: "Busy", value: "Busy" },
  { label: "Switched Off", value: "Switched Off" },
  { label: "Interested", value: "Interested" },
];

export function BulkAssignModal({
  open,
  onClose,
  onSuccess,
  employees,
  batches,
  selectedCandidateIds,
  unassignedCount,
  filteredTotal,
  activeFilter,
  initialBatchId,
}: BulkAssignModalProps) {
  const activeEmployees = useMemo(
    () => employees.filter((e) => e.isActive),
    [employees]
  );

  // Source Pool State
  const [sourcePool, setSourcePool] = useState<
    "unassigned" | "employee" | "batch" | "filter" | "selected"
  >("unassigned");
  const [sourceEmployeeId, setSourceEmployeeId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [onlyUnassignedInBatch, setOnlyUnassignedInBatch] = useState(true);
  const [sourceStatusFilter, setSourceStatusFilter] = useState("");
  const [sortOrder, setSortOrder] = useState<"oldest" | "newest" | "random">(
    "oldest"
  );

  // Live Available Count inside modal
  const [liveAvailableCount, setLiveAvailableCount] = useState(unassignedCount);
  const [countingPool, setCountingPool] = useState(false);

  // Distribution Mode State
  const [mode, setMode] = useState<
    "split_equally" | "custom_counts" | "percent_split" | "single_employee" | "unassign"
  >("split_equally");

  const [splitEmployeeIds, setSplitEmployeeIds] = useState<string[]>([]);
  const [maxLeads, setMaxLeads] = useState("");
  const [customCounts, setCustomCounts] = useState<Record<string, string>>({});
  const [percentMap, setPercentMap] = useState<Record<string, string>>({});
  const [singleTargetEmpId, setSingleTargetEmpId] = useState("");
  const [reason, setReason] = useState("Bulk lead allocation");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{
    assignedCount: number;
    allocationsApplied: Array<{
      employeeId: string;
      name: string;
      employeeCode: string;
      count: number;
    }>;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setError("");
    setResult(null);
    setSourceStatusFilter("");
    setSortOrder("oldest");

    if (initialBatchId) {
      setSourcePool("batch");
      setBatchId(initialBatchId);
      setOnlyUnassignedInBatch(true);
    } else if (selectedCandidateIds.length > 0) {
      setSourcePool("selected");
    } else {
      setSourcePool("unassigned");
      setBatchId(batches.find((b) => b.insertedCount > 0)?._id || "");
    }

    const firstWithLeads =
      employees.find((e) => (e.leadCount ?? 0) > 0)?._id ||
      activeEmployees[0]?._id ||
      "";
    setSourceEmployeeId(firstWithLeads);
    setSplitEmployeeIds(activeEmployees.map((e) => e._id));
    setSingleTargetEmpId(activeEmployees[0]?._id || "");
    setMaxLeads("");
    setCustomCounts({});
    setPercentMap({});
  }, [
    open,
    initialBatchId,
    selectedCandidateIds.length,
    activeEmployees,
    employees,
    batches,
  ]);

  // Fetch exact live count whenever source filters change
  useEffect(() => {
    if (!open) return;

    if (sourcePool === "selected") {
      setLiveAvailableCount(selectedCandidateIds.length);
      return;
    }

    let cancelled = false;
    const fetchLiveCount = async () => {
      setCountingPool(true);
      try {
        const qs = new URLSearchParams({ page: "1", limit: "1" });
        if (sourcePool === "unassigned") {
          qs.set("assignedTo", "unassigned");
          if (sourceStatusFilter) qs.set("status", sourceStatusFilter);
        } else if (sourcePool === "employee") {
          if (!sourceEmployeeId) {
            if (!cancelled) setLiveAvailableCount(0);
            return;
          }
          qs.set("assignedTo", sourceEmployeeId);
          if (sourceStatusFilter) qs.set("status", sourceStatusFilter);
        } else if (sourcePool === "batch") {
          if (!batchId) {
            if (!cancelled) setLiveAvailableCount(0);
            return;
          }
          qs.set("uploadBatchId", batchId);
          if (onlyUnassignedInBatch) qs.set("assignedTo", "unassigned");
          if (sourceStatusFilter) qs.set("status", sourceStatusFilter);
        } else if (sourcePool === "filter") {
          if (activeFilter.search) qs.set("search", activeFilter.search);
          if (activeFilter.status || sourceStatusFilter) {
            qs.set("status", sourceStatusFilter || activeFilter.status || "");
          }
          if (activeFilter.assignedTo) qs.set("assignedTo", activeFilter.assignedTo);
          if (activeFilter.uploadBatchId) {
            qs.set("uploadBatchId", activeFilter.uploadBatchId);
          }
          if (activeFilter.monthKey) qs.set("monthKey", activeFilter.monthKey);
          if (activeFilter.dateKey) qs.set("dateKey", activeFilter.dateKey);
        }

        const res = await api.get<{ pagination: { total: number } }>(
          `/api/candidates?${qs.toString()}`
        );
        if (!cancelled) {
          setLiveAvailableCount(res.pagination.total);
        }
      } catch {
        if (!cancelled) {
          setLiveAvailableCount(
            sourcePool === "unassigned" ? unassignedCount : filteredTotal
          );
        }
      } finally {
        if (!cancelled) setCountingPool(false);
      }
    };

    fetchLiveCount();
    return () => {
      cancelled = true;
    };
  }, [
    open,
    sourcePool,
    sourceEmployeeId,
    batchId,
    onlyUnassignedInBatch,
    sourceStatusFilter,
    activeFilter,
    selectedCandidateIds.length,
    unassignedCount,
    filteredTotal,
  ]);

  const effectiveTotalToDistribute = useMemo(() => {
    const parsedMax = Number(maxLeads || 0);
    if (Number.isFinite(parsedMax) && parsedMax > 0) {
      return Math.min(Math.floor(parsedMax), liveAvailableCount);
    }
    return liveAvailableCount;
  }, [maxLeads, liveAvailableCount]);

  const totalCustomRequested = useMemo(() => {
    return activeEmployees.reduce((sum, emp) => {
      const val = Number(customCounts[emp._id] || 0);
      return sum + (Number.isFinite(val) && val > 0 ? Math.floor(val) : 0);
    }, 0);
  }, [activeEmployees, customCounts]);

  const totalPercent = useMemo(() => {
    return activeEmployees.reduce((sum, emp) => {
      const val = Number(percentMap[emp._id] || 0);
      return sum + (Number.isFinite(val) && val > 0 ? val : 0);
    }, 0);
  }, [activeEmployees, percentMap]);

  // Exact integer counts computed from percentage split
  const percentCalculatedAllocations = useMemo(() => {
    if (effectiveTotalToDistribute <= 0 || totalPercent <= 0) return [];
    const selected = activeEmployees
      .map((e) => ({
        emp: e,
        pct: Math.max(0, Number(percentMap[e._id] || 0)),
      }))
      .filter((x) => x.pct > 0);

    let allocated = 0;
    const counts = selected.map((x) => {
      const exact = Math.floor(
        (effectiveTotalToDistribute * x.pct) / Math.max(100, totalPercent)
      );
      allocated += exact;
      return { employeeId: x.emp._id, name: x.emp.name, pct: x.pct, count: exact };
    });

    // Give rounding remainder 1-by-1 so 100% splits cleanly without losing leads
    if (Math.abs(totalPercent - 100) < 0.01) {
      let rem = effectiveTotalToDistribute - allocated;
      let i = 0;
      while (rem > 0 && counts.length > 0) {
        counts[i % counts.length].count += 1;
        rem--;
        i++;
      }
    }
    return counts;
  }, [activeEmployees, percentMap, effectiveTotalToDistribute, totalPercent]);

  const splitSummaryText = useMemo(() => {
    const k = splitEmployeeIds.length;
    const total = effectiveTotalToDistribute;
    if (k === 0) return "Select at least 1 employee to distribute";
    if (total === 0) return "0 leads available in selected source pool";
    if (total < k) {
      return `${total} lead${total > 1 ? "s" : ""} → 1 lead each to first ${total} selected employee${total > 1 ? "s" : ""}`;
    }
    const base = Math.floor(total / k);
    const rem = total % k;
    if (rem === 0) {
      return `${total.toLocaleString()} leads → ${base.toLocaleString()} each to ${k} employees`;
    }
    return `${total.toLocaleString()} leads → ${base.toLocaleString()}–${(base + 1).toLocaleString()} each across ${k} employees`;
  }, [splitEmployeeIds.length, effectiveTotalToDistribute]);

  const handleEvenFillCustom = () => {
    if (activeEmployees.length === 0 || effectiveTotalToDistribute <= 0) return;
    const perEmp = Math.floor(effectiveTotalToDistribute / activeEmployees.length);
    const rem = effectiveTotalToDistribute % activeEmployees.length;
    const next: Record<string, string> = {};
    activeEmployees.forEach((emp, i) => {
      next[emp._id] = String(perEmp + (i < rem ? 1 : 0));
    });
    setCustomCounts(next);
  };

  const handleEqualPercentFill = () => {
    if (activeEmployees.length === 0) return;
    const each = (100 / activeEmployees.length).toFixed(1).replace(/\.0$/, "");
    const next: Record<string, string> = {};
    activeEmployees.forEach((emp) => {
      next[emp._id] = each;
    });
    setPercentMap(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setResult(null);

    if (liveAvailableCount === 0) {
      setError("Selected source pool currently has 0 matching leads.");
      return;
    }

    // Build source specification for backend
    const payload: Record<string, unknown> = {
      sortOrder,
      reason: reason.trim() || "Bulk lead allocation",
    };

    if (sourcePool === "selected") {
      payload.sourcePool = "selected";
      payload.candidateIds = selectedCandidateIds;
    } else if (sourcePool === "unassigned") {
      payload.sourcePool = "unassigned";
      if (sourceStatusFilter) payload.filter = { status: sourceStatusFilter };
    } else if (sourcePool === "employee") {
      if (!sourceEmployeeId) {
        setError("Select a source employee.");
        return;
      }
      payload.sourcePool = "filter";
      payload.filter = {
        assignedTo: sourceEmployeeId,
        status: sourceStatusFilter || undefined,
      };
    } else if (sourcePool === "batch") {
      if (!batchId) {
        setError("Select an Excel batch.");
        return;
      }
      payload.sourcePool = "filter";
      payload.filter = {
        uploadBatchId: batchId,
        status: sourceStatusFilter || undefined,
      };
      payload.onlyUnassignedInPool = onlyUnassignedInBatch;
    } else {
      payload.sourcePool = "filter";
      payload.filter = {
        ...activeFilter,
        status: sourceStatusFilter || activeFilter.status || undefined,
      };
    }

    const parsedMax = Number(maxLeads || 0);
    const hasMax = Number.isFinite(parsedMax) && parsedMax > 0;

    if (mode === "split_equally") {
      if (splitEmployeeIds.length === 0) {
        setError("Select at least one employee.");
        return;
      }
      payload.mode = "split_equally";
      payload.employeeIds = splitEmployeeIds;
      if (hasMax) payload.maxLeads = Math.floor(parsedMax);
    } else if (mode === "single_employee") {
      if (!singleTargetEmpId) {
        setError("Select a target employee.");
        return;
      }
      payload.mode = "split_equally";
      payload.employeeIds = [singleTargetEmpId];
      if (hasMax) payload.maxLeads = Math.floor(parsedMax);
    } else if (mode === "custom_counts") {
      if (totalCustomRequested <= 0) {
        setError("Enter at least 1 lead count for an employee.");
        return;
      }
      payload.mode = "custom_counts";
      payload.allocations = activeEmployees
        .map((emp) => ({
          employeeId: emp._id,
          count: Math.max(0, Math.floor(Number(customCounts[emp._id] || 0))),
        }))
        .filter((a) => a.count > 0);
    } else if (mode === "percent_split") {
      const nonZero = percentCalculatedAllocations.filter((a) => a.count > 0);
      if (nonZero.length === 0) {
        setError("Enter valid percentages for employees.");
        return;
      }
      payload.mode = "custom_counts";
      payload.allocations = nonZero.map((a) => ({
        employeeId: a.employeeId,
        count: a.count,
      }));
    } else {
      payload.mode = "unassign";
      if (hasMax) payload.maxLeads = Math.floor(parsedMax);
    }

    setSubmitting(true);
    try {
      const res = await api.post<{
        assignedCount: number;
        allocationsApplied: Array<{
          employeeId: string;
          name: string;
          employeeCode: string;
          count: number;
        }>;
      }>("/api/candidates/bulk-assign", payload);

      setResult(res);
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bulk assignment failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => !submitting && onClose()}
      title="Bulk Lead Distribution Studio"
      subtitle="Pick any source pool and distribute leads with full control — Equal Split, Exact Count, Percentage, Single Owner, or Unassign"
      maxWidthClass="max-w-3xl"
    >
      {error && (
        <div className="mb-3 p-3 rounded-xl bg-[#FDECEC] text-[#D93025] text-xs font-semibold">
          {error}
        </div>
      )}

      {result ? (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900">
            <div className="flex items-center gap-2 font-bold text-sm mb-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              {mode === "unassign"
                ? `Moved ${result.assignedCount.toLocaleString()} leads back to Unassigned Pool`
                : `Successfully distributed ${result.assignedCount.toLocaleString()} leads!`}
            </div>
            {result.allocationsApplied.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-3">
                {result.allocationsApplied.map((a) => (
                  <div
                    key={a.employeeId}
                    className="flex items-center justify-between px-3 py-2 rounded-xl bg-white border border-emerald-100 text-xs"
                  >
                    <span className="font-semibold text-slate-800">
                      {a.name} ({a.employeeCode})
                    </span>
                    <span className="font-bold text-emerald-700 tabular-nums">
                      +{a.count.toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-full bg-[#4C5CE5] text-white text-xs font-bold cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Step 1: Flexible Source Picker */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                1. Source Pool (Which Leads to Pick?)
              </p>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-indigo-100 text-xs font-bold text-[#4C5CE5]">
                <Sparkles className="w-3.5 h-3.5" />
                {countingPool
                  ? "Checking pool..."
                  : `${liveAvailableCount.toLocaleString()} leads ready`}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {[
                { key: "unassigned", label: "Unassigned Pool", count: unassignedCount },
                { key: "employee", label: "From Employee", count: null },
                { key: "batch", label: "Excel Batch", count: null },
                { key: "filter", label: "Table Filter", count: filteredTotal },
                {
                  key: "selected",
                  label: "Checked Rows",
                  count: selectedCandidateIds.length,
                  disabled: selectedCandidateIds.length === 0,
                },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  disabled={opt.disabled}
                  onClick={() =>
                    setSourcePool(
                      opt.key as
                        | "unassigned"
                        | "employee"
                        | "batch"
                        | "filter"
                        | "selected"
                    )
                  }
                  className={`p-2.5 rounded-xl border text-left text-xs transition cursor-pointer disabled:opacity-40 ${
                    sourcePool === opt.key
                      ? "bg-[#4C5CE5] border-[#4C5CE5] text-white shadow-xs font-bold"
                      : "bg-white border-slate-200 text-slate-700 hover:bg-slate-100/70 font-semibold"
                  }`}
                >
                  <p className="truncate">{opt.label}</p>
                  {opt.count !== null && (
                    <p
                      className={`text-[11px] mt-0.5 tabular-nums ${
                        sourcePool === opt.key ? "text-indigo-100" : "text-slate-400"
                      }`}
                    >
                      {opt.count.toLocaleString()} leads
                    </p>
                  )}
                </button>
              ))}
            </div>

            {sourcePool === "employee" && (
              <select
                value={sourceEmployeeId}
                onChange={(e) => setSourceEmployeeId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold"
              >
                {employees.map((emp) => (
                  <option key={emp._id} value={emp._id}>
                    {emp.name} ({emp.employeeCode}) —{" "}
                    {(emp.leadCount ?? 0).toLocaleString()} leads
                  </option>
                ))}
              </select>
            )}

            {sourcePool === "batch" && (
              <div className="space-y-2">
                <select
                  value={batchId}
                  onChange={(e) => setBatchId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold"
                >
                  <option value="">-- Select Excel Batch --</option>
                  {batches
                    .filter((b) => b.insertedCount > 0)
                    .map((b) => (
                      <option key={b._id} value={b._id}>
                        {b.batchName} ({b.insertedCount.toLocaleString()} leads)
                      </option>
                    ))}
                </select>
                <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={onlyUnassignedInBatch}
                    onChange={(e) => setOnlyUnassignedInBatch(e.target.checked)}
                  />
                  Only pick unassigned leads from this batch (uncheck to allow
                  re-assigning)
                </label>
              </div>
            )}

            {sourcePool !== "selected" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">
                    Filter Source by Lead Status
                  </label>
                  <select
                    value={sourceStatusFilter}
                    onChange={(e) => setSourceStatusFilter(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                  >
                    {LEAD_STATUS_FILTERS.map((st) => (
                      <option key={st.label} value={st.value}>
                        {st.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">
                    Lead Selection Order
                  </label>
                  <select
                    value={sortOrder}
                    onChange={(e) =>
                      setSortOrder(
                        e.target.value as "oldest" | "newest" | "random"
                      )
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                  >
                    <option value="oldest">Oldest First (FIFO)</option>
                    <option value="newest">Newest Uploaded First</option>
                    <option value="random">Random Shuffle</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Step 2: 5 Flexible Assignment Methods */}
          <div className="space-y-3">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              2. Distribution Strategy
            </p>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {[
                { key: "split_equally", label: "Equal Split", icon: Shuffle },
                { key: "custom_counts", label: "Exact Counts", icon: Users },
                { key: "percent_split", label: "% Split", icon: Percent },
                { key: "single_employee", label: "All to 1 Emp", icon: UserCheck },
                { key: "unassign", label: "Unassign", icon: UserMinus },
              ].map((m) => {
                const Icon = m.icon;
                const active = mode === m.key;
                const isUnassign = m.key === "unassign";
                return (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => setMode(m.key as typeof mode)}
                    className={`flex items-center justify-center gap-1.5 py-2.5 px-2.5 rounded-xl border text-xs font-bold cursor-pointer transition ${
                      active
                        ? isUnassign
                          ? "bg-amber-600 border-amber-600 text-white shadow-xs"
                          : "bg-[#4C5CE5] border-[#4C5CE5] text-white shadow-xs"
                        : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{m.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Quantity Cap Presets (shared for Equal, % Split, Single Emp, Unassign) */}
            {mode !== "custom_counts" && (
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-white border border-slate-200">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-bold text-slate-600 mr-1">
                    How many leads:
                  </span>
                  <button
                    type="button"
                    onClick={() => setMaxLeads("")}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                      maxLeads === ""
                        ? "bg-[#4C5CE5] text-white"
                        : "bg-slate-100 text-slate-700"
                    }`}
                  >
                    All ({liveAvailableCount.toLocaleString()})
                  </button>
                  {[100, 500, 1000, 2000, 5000].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setMaxLeads(String(preset))}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                        maxLeads === String(preset)
                          ? "bg-[#4C5CE5] text-white"
                          : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                      }`}
                    >
                      {preset.toLocaleString()}
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min={1}
                  value={maxLeads}
                  onChange={(e) => setMaxLeads(e.target.value)}
                  placeholder="Custom qty..."
                  className="w-28 px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-bold"
                />
              </div>
            )}

            {/* Mode 1: Equal Split */}
            {mode === "split_equally" && (
              <div className="p-3.5 rounded-2xl border border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700">
                    Pick Team Members ({splitEmployeeIds.length}/
                    {activeEmployees.length})
                  </span>
                  <div className="flex gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        setSplitEmployeeIds(activeEmployees.map((e) => e._id))
                      }
                      className="text-[#4C5CE5] font-semibold hover:underline cursor-pointer"
                    >
                      Select All
                    </button>
                    <button
                      type="button"
                      onClick={() => setSplitEmployeeIds([])}
                      className="text-slate-500 font-semibold hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto">
                  {activeEmployees.map((emp) => {
                    const checked = splitEmployeeIds.includes(emp._id);
                    return (
                      <label
                        key={emp._id}
                        className={`flex items-center justify-between px-3 py-2 rounded-xl border text-xs cursor-pointer ${
                          checked
                            ? "bg-[#EEF2FF] border-indigo-200 text-slate-900 font-semibold"
                            : "bg-white border-slate-200 text-slate-600"
                        }`}
                      >
                        <span className="flex items-center gap-2 truncate">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setSplitEmployeeIds((prev) =>
                                e.target.checked
                                  ? [...prev, emp._id]
                                  : prev.filter((id) => id !== emp._id)
                              )
                            }
                          />
                          <span className="truncate">{emp.name}</span>
                        </span>
                        <span className="text-[11px] text-slate-500 tabular-nums ml-2">
                          {(emp.leadCount ?? 0).toLocaleString()} leads
                        </span>
                      </label>
                    );
                  })}
                </div>

                <div className="p-2.5 rounded-xl bg-[#EEF2FF] text-xs text-[#4C5CE5] font-bold">
                  {splitSummaryText}
                </div>
              </div>
            )}

            {/* Mode 2: Exact Counts */}
            {mode === "custom_counts" && (
              <div className="p-3.5 rounded-2xl border border-slate-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700">
                    Type Count Per Employee (Requested:{" "}
                    <span className="text-[#4C5CE5]">
                      {totalCustomRequested.toLocaleString()}
                    </span>{" "}
                    / Available:{" "}
                    <span className="text-slate-900">
                      {liveAvailableCount.toLocaleString()}
                    </span>
                    )
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleEvenFillCustom}
                      className="px-2.5 py-1 rounded-full bg-[#EEF2FF] text-[#4C5CE5] text-[11px] font-bold cursor-pointer"
                    >
                      Auto-Split Equally
                    </button>
                    <button
                      type="button"
                      onClick={() => setCustomCounts({})}
                      className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 text-[11px] font-bold cursor-pointer"
                    >
                      Reset
                    </button>
                  </div>
                </div>

                <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded-xl">
                  {activeEmployees.map((emp) => (
                    <div
                      key={emp._id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-white"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-800 truncate">
                          {emp.name}{" "}
                          <span className="font-normal text-slate-400">
                            ({emp.employeeCode})
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Holding: {(emp.leadCount ?? 0).toLocaleString()} leads
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {[100, 500, 1000, 2000].map((inc) => (
                          <button
                            key={inc}
                            type="button"
                            onClick={() =>
                              setCustomCounts((prev) => ({
                                ...prev,
                                [emp._id]: String(
                                  (Number(prev[emp._id] || 0) || 0) + inc
                                ),
                              }))
                            }
                            className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer"
                          >
                            +{inc >= 1000 ? `${inc / 1000}k` : inc}
                          </button>
                        ))}
                        <input
                          type="number"
                          min={0}
                          placeholder="0"
                          value={customCounts[emp._id] || ""}
                          onChange={(e) =>
                            setCustomCounts((prev) => ({
                              ...prev,
                              [emp._id]: e.target.value,
                            }))
                          }
                          className="w-20 px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-right tabular-nums"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Mode 3: Percentage Split */}
            {mode === "percent_split" && (
              <div className="p-3.5 rounded-2xl border border-slate-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700">
                    Set Share % Per Employee (Total:{" "}
                    <span
                      className={
                        Math.abs(totalPercent - 100) < 0.01
                          ? "text-emerald-600"
                          : "text-[#4C5CE5]"
                      }
                    >
                      {totalPercent.toFixed(1).replace(/\.0$/, "")}%
                    </span>
                    )
                  </span>
                  <button
                    type="button"
                    onClick={handleEqualPercentFill}
                    className="px-2.5 py-1 rounded-full bg-[#EEF2FF] text-[#4C5CE5] text-[11px] font-bold cursor-pointer"
                  >
                    Equal % Across All
                  </button>
                </div>

                <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded-xl">
                  {activeEmployees.map((emp) => {
                    const calc = percentCalculatedAllocations.find(
                      (a) => a.employeeId === emp._id
                    );
                    return (
                      <div
                        key={emp._id}
                        className="flex items-center justify-between gap-3 px-3 py-2 bg-white"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-800 truncate">
                            {emp.name}
                          </p>
                          <p className="text-[11px] text-emerald-600 font-semibold">
                            Will receive:{" "}
                            {(calc?.count ?? 0).toLocaleString()} leads
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step="any"
                            placeholder="0"
                            value={percentMap[emp._id] || ""}
                            onChange={(e) =>
                              setPercentMap((prev) => ({
                                ...prev,
                                [emp._id]: e.target.value,
                              }))
                            }
                            className="w-20 px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-right"
                          />
                          <span className="text-xs font-bold text-slate-500">%</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Mode 4: Single Employee */}
            {mode === "single_employee" && (
              <div className="p-3.5 rounded-2xl border border-slate-200 space-y-2.5">
                <label className="block text-xs font-bold text-slate-700">
                  Assign {effectiveTotalToDistribute.toLocaleString()} leads
                  directly to:
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto">
                  {activeEmployees.map((emp) => (
                    <label
                      key={emp._id}
                      className={`flex items-center justify-between px-3 py-2.5 rounded-xl border text-xs cursor-pointer ${
                        singleTargetEmpId === emp._id
                          ? "bg-[#EEF2FF] border-[#4C5CE5] font-bold text-slate-900"
                          : "bg-white border-slate-200 text-slate-700"
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="radio"
                          checked={singleTargetEmpId === emp._id}
                          onChange={() => setSingleTargetEmpId(emp._id)}
                        />
                        {emp.name}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {(emp.leadCount ?? 0).toLocaleString()} leads
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {/* Mode 5: Unassign */}
            {mode === "unassign" && (
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                Up to <strong>{effectiveTotalToDistribute.toLocaleString()}</strong>{" "}
                assigned leads from the selected source will be moved back to the{" "}
                <strong>Unassigned Pool</strong>.
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Allocation Reason / Note
            </label>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Dec 10k campaign batch distribution"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="px-4 py-2 rounded-full border border-slate-200 text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || liveAvailableCount === 0}
              className={`px-5 py-2.5 rounded-full text-white text-xs font-bold cursor-pointer disabled:opacity-50 ${
                mode === "unassign"
                  ? "bg-amber-600 hover:bg-amber-700"
                  : "bg-[#4C5CE5] hover:bg-[#3e4ed6]"
              }`}
            >
              {submitting
                ? "Processing..."
                : mode === "unassign"
                  ? `Unassign Leads`
                  : `Confirm & Distribute Leads`}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
