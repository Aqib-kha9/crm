"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Users, Shuffle, UserMinus, CheckCircle2 } from "lucide-react";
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

  const [sourcePool, setSourcePool] = useState<
    "unassigned" | "filter" | "batch" | "selected"
  >("unassigned");
  const [batchId, setBatchId] = useState("");
  const [onlyUnassignedInBatch, setOnlyUnassignedInBatch] = useState(true);
  const [mode, setMode] = useState<"split_equally" | "custom_counts" | "unassign">(
    "split_equally"
  );

  const [splitEmployeeIds, setSplitEmployeeIds] = useState<string[]>([]);
  const [maxLeads, setMaxLeads] = useState("");
  const [customCounts, setCustomCounts] = useState<Record<string, string>>({});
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
    if (initialBatchId) {
      setSourcePool("batch");
      setBatchId(initialBatchId);
      setOnlyUnassignedInBatch(true);
    } else if (selectedCandidateIds.length > 0) {
      setSourcePool("selected");
    } else {
      setSourcePool("unassigned");
    }
    setSplitEmployeeIds(activeEmployees.map((e) => e._id));
    setMaxLeads("");
    setCustomCounts({});
  }, [open, initialBatchId, selectedCandidateIds.length, activeEmployees]);

  const totalCustomRequested = useMemo(() => {
    return activeEmployees.reduce((sum, emp) => {
      const val = Number(customCounts[emp._id] || 0);
      return sum + (Number.isFinite(val) && val > 0 ? Math.floor(val) : 0);
    }, 0);
  }, [activeEmployees, customCounts]);

  const estimatedPoolCap = useMemo(() => {
    if (sourcePool === "selected") return selectedCandidateIds.length;
    if (sourcePool === "unassigned") return unassignedCount;
    if (sourcePool === "filter") return filteredTotal;
    const b = batches.find((item) => item._id === batchId);
    return b?.insertedCount || 0;
  }, [sourcePool, selectedCandidateIds.length, unassignedCount, filteredTotal, batches, batchId]);

  const effectiveTotalToSplit = useMemo(() => {
    const parsedMax = Number(maxLeads || 0);
    if (Number.isFinite(parsedMax) && parsedMax > 0) {
      return estimatedPoolCap > 0 ? Math.min(parsedMax, estimatedPoolCap) : parsedMax;
    }
    return estimatedPoolCap;
  }, [maxLeads, estimatedPoolCap]);

  const handleEvenFillCustom = () => {
    if (activeEmployees.length === 0) return;
    const total = effectiveTotalToSplit || 0;
    if (total <= 0) return;
    const perEmp = Math.floor(total / activeEmployees.length);
    const rem = total % activeEmployees.length;
    const next: Record<string, string> = {};
    activeEmployees.forEach((emp, i) => {
      next[emp._id] = String(perEmp + (i < rem ? 1 : 0));
    });
    setCustomCounts(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setResult(null);

    if (sourcePool === "batch" && !batchId) {
      setError("Please select an upload batch.");
      return;
    }
    if (sourcePool === "selected" && selectedCandidateIds.length === 0) {
      setError("No candidates selected on the current page.");
      return;
    }
    if (mode === "split_equally" && splitEmployeeIds.length === 0) {
      setError("Select at least one employee to split leads across.");
      return;
    }
    if (mode === "custom_counts" && totalCustomRequested <= 0) {
      setError("Enter at least 1 lead count for an employee.");
      return;
    }

    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        mode,
        reason: reason.trim() || "Bulk lead allocation",
      };

      if (sourcePool === "selected") {
        payload.sourcePool = "selected";
        payload.candidateIds = selectedCandidateIds;
      } else if (sourcePool === "batch") {
        payload.sourcePool = "filter";
        payload.filter = { uploadBatchId: batchId };
        payload.onlyUnassignedInPool = onlyUnassignedInBatch;
      } else if (sourcePool === "filter") {
        payload.sourcePool = "filter";
        payload.filter = activeFilter;
      } else {
        payload.sourcePool = "unassigned";
      }

      if (mode === "split_equally") {
        payload.employeeIds = splitEmployeeIds;
        const parsedMax = Number(maxLeads || 0);
        if (Number.isFinite(parsedMax) && parsedMax > 0) {
          payload.maxLeads = Math.floor(parsedMax);
        }
      } else if (mode === "custom_counts") {
        payload.allocations = activeEmployees
          .map((emp) => ({
            employeeId: emp._id,
            count: Math.max(0, Math.floor(Number(customCounts[emp._id] || 0))),
          }))
          .filter((a) => a.count > 0);
      }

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
      title="Bulk Assign Leads to Employees"
      subtitle="Distribute thousands of leads equally or set exact lead counts per employee"
      maxWidthClass="max-w-2xl"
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
                ? `Moved ${result.assignedCount.toLocaleString()} leads to Unassigned Pool`
                : `Successfully assigned ${result.assignedCount.toLocaleString()} leads!`}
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
          {/* Step 1: Source Pool */}
          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2.5">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              1. Pick Leads Source Pool
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label
                className={`flex items-center justify-between p-2.5 rounded-xl border text-xs cursor-pointer transition ${
                  sourcePool === "unassigned"
                    ? "bg-[#EEF2FF] border-[#4C5CE5] text-[#141b2d] font-bold"
                    : "bg-white border-slate-200 text-slate-600"
                }`}
              >
                <span className="flex items-center gap-2">
                  <input
                    type="radio"
                    checked={sourcePool === "unassigned"}
                    onChange={() => setSourcePool("unassigned")}
                  />
                  Unassigned Pool
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white text-[#4C5CE5] font-bold tabular-nums">
                  {unassignedCount.toLocaleString()}
                </span>
              </label>

              <label
                className={`flex items-center justify-between p-2.5 rounded-xl border text-xs cursor-pointer transition ${
                  sourcePool === "filter"
                    ? "bg-[#EEF2FF] border-[#4C5CE5] text-[#141b2d] font-bold"
                    : "bg-white border-slate-200 text-slate-600"
                }`}
              >
                <span className="flex items-center gap-2">
                  <input
                    type="radio"
                    checked={sourcePool === "filter"}
                    onChange={() => setSourcePool("filter")}
                  />
                  Current Filter View
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white text-[#4C5CE5] font-bold tabular-nums">
                  {filteredTotal.toLocaleString()}
                </span>
              </label>

              <label
                className={`flex items-center justify-between p-2.5 rounded-xl border text-xs cursor-pointer transition ${
                  sourcePool === "batch"
                    ? "bg-[#EEF2FF] border-[#4C5CE5] text-[#141b2d] font-bold"
                    : "bg-white border-slate-200 text-slate-600"
                }`}
              >
                <span className="flex items-center gap-2">
                  <input
                    type="radio"
                    checked={sourcePool === "batch"}
                    onChange={() => setSourcePool("batch")}
                  />
                  Specific Excel Batch
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white text-slate-600 font-bold tabular-nums">
                  {batches.length}
                </span>
              </label>

              <label
                className={`flex items-center justify-between p-2.5 rounded-xl border text-xs cursor-pointer transition ${
                  sourcePool === "selected"
                    ? "bg-[#EEF2FF] border-[#4C5CE5] text-[#141b2d] font-bold"
                    : "bg-white border-slate-200 text-slate-600"
                } ${selectedCandidateIds.length === 0 ? "opacity-50" : ""}`}
              >
                <span className="flex items-center gap-2">
                  <input
                    type="radio"
                    disabled={selectedCandidateIds.length === 0}
                    checked={sourcePool === "selected"}
                    onChange={() => setSourcePool("selected")}
                  />
                  Checked Rows
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white text-slate-700 font-bold tabular-nums">
                  {selectedCandidateIds.length}
                </span>
              </label>
            </div>

            {sourcePool === "batch" && (
              <div className="pt-1 space-y-2">
                <select
                  value={batchId}
                  onChange={(e) => setBatchId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium"
                >
                  <option value="">-- Select Excel Upload Batch --</option>
                  {batches.map((b) => (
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
                  Only assign unassigned leads from this batch
                </label>
              </div>
            )}
          </div>

          {/* Step 2: Assignment Mode */}
          <div className="space-y-3">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              2. How Should Leads Be Distributed?
            </p>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setMode("split_equally")}
                className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border text-xs font-bold cursor-pointer transition ${
                  mode === "split_equally"
                    ? "bg-[#4C5CE5] border-[#4C5CE5] text-white shadow-sm"
                    : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                }`}
              >
                <Shuffle className="w-3.5 h-3.5" />
                Split Equally
              </button>
              <button
                type="button"
                onClick={() => setMode("custom_counts")}
                className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border text-xs font-bold cursor-pointer transition ${
                  mode === "custom_counts"
                    ? "bg-[#4C5CE5] border-[#4C5CE5] text-white shadow-sm"
                    : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                Custom Counts
              </button>
              <button
                type="button"
                onClick={() => setMode("unassign")}
                className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border text-xs font-bold cursor-pointer transition ${
                  mode === "unassign"
                    ? "bg-amber-600 border-amber-600 text-white shadow-sm"
                    : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                }`}
              >
                <UserMinus className="w-3.5 h-3.5" />
                Unassign
              </button>
            </div>

            {mode === "split_equally" && (
              <div className="p-3.5 rounded-2xl border border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700">
                    Select Employees ({splitEmployeeIds.length}/{activeEmployees.length})
                  </span>
                  <div className="flex gap-2 text-xs">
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
                          {emp.leadCount ?? 0} leads
                        </span>
                      </label>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 items-end">
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">
                      Max Leads to Assign (blank = all available)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={maxLeads}
                      onChange={(e) => setMaxLeads(e.target.value)}
                      placeholder={`All (${estimatedPoolCap.toLocaleString()})`}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                    />
                  </div>
                  <div className="p-2.5 rounded-xl bg-indigo-50 text-xs text-indigo-800 font-semibold">
                    {splitEmployeeIds.length > 0 && effectiveTotalToSplit > 0
                      ? `≈ ${Math.floor(
                          effectiveTotalToSplit / splitEmployeeIds.length
                        ).toLocaleString()} leads each × ${splitEmployeeIds.length} employees`
                      : "Select employees to preview equal split"}
                  </div>
                </div>
              </div>
            )}

            {mode === "custom_counts" && (
              <div className="p-3.5 rounded-2xl border border-slate-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700">
                    Type Lead Count Per Employee (Requested:{" "}
                    <span className="text-[#4C5CE5]">
                      {totalCustomRequested.toLocaleString()}
                    </span>{" "}
                    / Available:{" "}
                    <span className="text-slate-900">
                      {estimatedPoolCap.toLocaleString()}
                    </span>
                    )
                  </span>
                  <button
                    type="button"
                    onClick={handleEvenFillCustom}
                    className="px-2.5 py-1 rounded-full bg-[#EEF2FF] text-[#4C5CE5] text-[11px] font-bold cursor-pointer"
                  >
                    Auto-Fill Equal
                  </button>
                </div>

                <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded-xl">
                  {activeEmployees.map((emp) => (
                    <div
                      key={emp._id}
                      className="flex items-center justify-between gap-3 px-3 py-2 bg-white"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-800 truncate">
                          {emp.name}{" "}
                          <span className="font-normal text-slate-400">
                            ({emp.employeeCode})
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Currently holding: {(emp.leadCount ?? 0).toLocaleString()} leads
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setCustomCounts((prev) => ({
                              ...prev,
                              [emp._id]: String(
                                (Number(prev[emp._id] || 0) || 0) + 500
                              ),
                            }))
                          }
                          className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer"
                        >
                          +500
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setCustomCounts((prev) => ({
                              ...prev,
                              [emp._id]: String(
                                (Number(prev[emp._id] || 0) || 0) + 1000
                              ),
                            }))
                          }
                          className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer"
                        >
                          +1k
                        </button>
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
                          className="w-24 px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-right tabular-nums"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {mode === "unassign" && (
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                All assigned leads from the chosen scope will be moved back to the{" "}
                <strong>Unassigned Pool</strong> so you can re-allocate them anytime.
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Transfer / Allocation Note
            </label>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Dec 10k campaign batch split"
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
              disabled={submitting}
              className={`px-5 py-2.5 rounded-full text-white text-xs font-bold cursor-pointer disabled:opacity-50 ${
                mode === "unassign"
                  ? "bg-amber-600 hover:bg-amber-700"
                  : "bg-[#4C5CE5] hover:bg-[#3e4ed6]"
              }`}
            >
              {submitting
                ? "Processing..."
                : mode === "unassign"
                  ? "Unassign Leads"
                  : "Assign Leads Now"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
