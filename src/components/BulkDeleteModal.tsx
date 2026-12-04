"use client";

import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Trash2 } from "lucide-react";
import { Modal } from "@/components/Modal";
import { api } from "@/lib/client-api";
import type {
  ActiveFilterSnapshot,
  BulkBatchOption,
} from "@/components/BulkAssignModal";

interface BulkDeleteModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  selectedCandidateIds: string[];
  filteredTotal: number;
  unassignedCount: number;
  batches: BulkBatchOption[];
  activeFilter: ActiveFilterSnapshot;
}

export function BulkDeleteModal({
  open,
  onClose,
  onSuccess,
  selectedCandidateIds,
  filteredTotal,
  unassignedCount,
  batches,
  activeFilter,
}: BulkDeleteModalProps) {
  const [mode, setMode] = useState<
    "selected" | "filter" | "all_unassigned" | "batch"
  >("selected");
  const [batchId, setBatchId] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    setConfirmText("");
    setBatchId("");
    if (selectedCandidateIds.length > 0) {
      setMode("selected");
    } else if (unassignedCount > 0) {
      setMode("all_unassigned");
    } else {
      setMode("filter");
    }
  }, [open, selectedCandidateIds.length, unassignedCount]);

  const targetCount = useMemo(() => {
    if (mode === "selected") return selectedCandidateIds.length;
    if (mode === "all_unassigned") return unassignedCount;
    if (mode === "filter") return filteredTotal;
    return batches.find((b) => b._id === batchId)?.insertedCount || 0;
  }, [mode, selectedCandidateIds.length, unassignedCount, filteredTotal, batches, batchId]);

  const requiresKeyword = targetCount > 100 || mode === "batch";

  const handleDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (mode === "batch" && !batchId) {
      setError("Please select an upload batch to delete.");
      return;
    }
    if (targetCount === 0 && mode !== "batch") {
      setError("No leads match the selected delete mode.");
      return;
    }
    if (requiresKeyword && confirmText.trim().toUpperCase() !== "DELETE") {
      setError('Type "DELETE" below to confirm deleting a large batch.');
      return;
    }

    setDeleting(true);
    try {
      if (mode === "batch") {
        await api.delete(`/api/candidates/batches/${batchId}`);
      } else {
        await api.post("/api/candidates/bulk-delete", {
          mode,
          ids: mode === "selected" ? selectedCandidateIds : [],
          filter: mode === "filter" ? activeFilter : undefined,
        });
      }
      onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bulk delete failed");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => !deleting && onClose()}
      title="Bulk Delete Leads"
      subtitle="Safely remove selected rows, unassigned pool, filtered results, or an entire Excel batch"
      maxWidthClass="max-w-lg"
    >
      {error && (
        <div className="mb-3 p-3 rounded-xl bg-[#FDECEC] text-[#D93025] text-xs font-semibold">
          {error}
        </div>
      )}

      <form onSubmit={handleDelete} className="space-y-4">
        <div className="space-y-2">
          <label
            className={`flex items-center justify-between p-3 rounded-xl border text-xs cursor-pointer ${
              mode === "selected"
                ? "bg-rose-50 border-rose-300 text-rose-900 font-bold"
                : "bg-white border-slate-200 text-slate-700"
            } ${selectedCandidateIds.length === 0 ? "opacity-50" : ""}`}
          >
            <span className="flex items-center gap-2">
              <input
                type="radio"
                disabled={selectedCandidateIds.length === 0}
                checked={mode === "selected"}
                onChange={() => setMode("selected")}
              />
              Checked Rows on Current Page
            </span>
            <span className="font-bold tabular-nums">
              {selectedCandidateIds.length.toLocaleString()} leads
            </span>
          </label>

          <label
            className={`flex items-center justify-between p-3 rounded-xl border text-xs cursor-pointer ${
              mode === "filter"
                ? "bg-rose-50 border-rose-300 text-rose-900 font-bold"
                : "bg-white border-slate-200 text-slate-700"
            }`}
          >
            <span className="flex items-center gap-2">
              <input
                type="radio"
                checked={mode === "filter"}
                onChange={() => setMode("filter")}
              />
              All Leads Matching Current Search & Filters
            </span>
            <span className="font-bold tabular-nums">
              {filteredTotal.toLocaleString()} leads
            </span>
          </label>

          <label
            className={`flex items-center justify-between p-3 rounded-xl border text-xs cursor-pointer ${
              mode === "all_unassigned"
                ? "bg-rose-50 border-rose-300 text-rose-900 font-bold"
                : "bg-white border-slate-200 text-slate-700"
            }`}
          >
            <span className="flex items-center gap-2">
              <input
                type="radio"
                checked={mode === "all_unassigned"}
                onChange={() => setMode("all_unassigned")}
              />
              Entire Unassigned Pool
            </span>
            <span className="font-bold tabular-nums">
              {unassignedCount.toLocaleString()} leads
            </span>
          </label>

          <label
            className={`flex items-center justify-between p-3 rounded-xl border text-xs cursor-pointer ${
              mode === "batch"
                ? "bg-rose-50 border-rose-300 text-rose-900 font-bold"
                : "bg-white border-slate-200 text-slate-700"
            }`}
          >
            <span className="flex items-center gap-2">
              <input
                type="radio"
                checked={mode === "batch"}
                onChange={() => setMode("batch")}
              />
              Delete Entire Excel Upload Batch
            </span>
            <span className="font-bold tabular-nums">{batches.length} batches</span>
          </label>

          {mode === "batch" && (
            <select
              value={batchId}
              onChange={(e) => setBatchId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-medium"
            >
              <option value="">-- Select Upload Batch to Delete --</option>
              {batches.map((b) => (
                <option key={b._id} value={b._id}>
                  {b.batchName} ({b.insertedCount.toLocaleString()} leads)
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="p-3.5 rounded-2xl bg-rose-50/70 border border-rose-200 text-xs text-rose-900 flex gap-2.5">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">
              Permanent cascade deletion ({targetCount.toLocaleString()} leads)
            </p>
            <p className="text-rose-700 mt-0.5">
              Linked call logs, recordings metadata, transfers, and file logins for
              deleted leads will also be cleaned up.
            </p>
          </div>
        </div>

        {requiresKeyword && (
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Type <span className="font-mono text-rose-600">DELETE</span> to confirm
            </label>
            <input
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="DELETE"
              className="w-full px-3 py-2 rounded-xl border border-rose-200 text-xs font-bold uppercase"
            />
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={deleting}
            onClick={onClose}
            className="px-4 py-2 rounded-full border border-slate-200 text-xs font-semibold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={deleting}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[#D93025] hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {deleting
              ? "Deleting..."
              : `Delete ${targetCount.toLocaleString()} Leads`}
          </button>
        </div>
      </form>
    </Modal>
  );
}
