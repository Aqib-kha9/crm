"use client";

import React, { useEffect, useState, useCallback } from "react";
import { ArrowRight, CheckSquare, Square, ArrowLeftRight } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { AvatarInitials, EmptyState, SurfaceCard } from "@/components/UiPrimitives";
import { api, formatDateTime } from "@/lib/client-api";

interface EmployeeItem {
  _id: string;
  name: string;
  employeeCode: string;
  isActive: boolean;
  metrics?: { assignedCandidates: number };
}

interface CandidateItem {
  _id: string;
  name: string;
  phone: string;
  status: string;
  assignedTo?: { _id: string; name: string } | null;
}

interface TransferItem {
  _id: string;
  candidateId?: { name: string; phone: string };
  fromEmployeeId?: { name: string } | null;
  toEmployeeId?: { name: string };
  reason: string;
  transferType: string;
  transferredAt: string;
}

export default function TransfersPage() {
  const [employees, setEmployees] = useState<EmployeeItem[]>([]);
  const [candidates, setCandidates] = useState<CandidateItem[]>([]);
  const [transfers, setTransfers] = useState<TransferItem[]>([]);
  const [sourceEmp, setSourceEmp] = useState<string>("unassigned");
  const [destEmp, setDestEmp] = useState<string>("");
  const [reason, setReason] = useState("Workload balancing / follow-up pending");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const loadAll = useCallback(async () => {
    const [empRes, candRes, trRes] = await Promise.all([
      api.get<{ employees: EmployeeItem[] }>("/api/employees?role=employee"),
      api.get<{ candidates: CandidateItem[] }>(
        `/api/candidates?limit=100&assignedTo=${sourceEmp}`
      ),
      api.get<{ transfers: TransferItem[] }>("/api/transfers?limit=40"),
    ]);
    setEmployees(empRes.employees);
    setCandidates(candRes.candidates);
    setTransfers(trRes.transfers);
    setSelectedIds([]);
  }, [sourceEmp]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const toggleAll = () => {
    if (selectedIds.length === candidates.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(candidates.map((c) => c._id));
    }
  };

  const executeTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedIds.length || !destEmp) return;
    setSubmitting(true);
    try {
      await api.post("/api/transfers", {
        candidateIds: selectedIds,
        toEmployeeId: destEmp,
        reason,
      });
      await loadAll();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Transfer failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell
      title="Lead Transfer Console"
      subtitle="Transfer individual or bulk leads with live count sync and immutable audit history"
    >
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <SurfaceCard className="xl:col-span-2 p-6 space-y-5">
          <form onSubmit={executeTransfer} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Source Leads From
                </label>
                <select
                  value={sourceEmp}
                  onChange={(e) => setSourceEmp(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
                >
                  <option value="unassigned">Unassigned Pool</option>
                  {employees.map((e) => (
                    <option key={e._id} value={e._id}>
                      {e.name} ({e.metrics?.assignedCandidates ?? 0})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Transfer To Employee *
                </label>
                <select
                  required
                  value={destEmp}
                  onChange={(e) => setDestEmp(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
                >
                  <option value="">Select Destination</option>
                  {employees
                    .filter((e) => e.isActive && e._id !== sourceEmp)
                    .map((e) => (
                      <option key={e._id} value={e._id}>
                        {e.name} ({e.metrics?.assignedCandidates ?? 0})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Reason *
                </label>
                <input
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={toggleAll}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600 cursor-pointer"
              >
                {selectedIds.length === candidates.length &&
                candidates.length > 0 ? (
                  <CheckSquare className="w-4 h-4" />
                ) : (
                  <Square className="w-4 h-4" />
                )}
                Select All ({candidates.length})
              </button>
              <button
                type="submit"
                disabled={submitting || selectedIds.length === 0 || !destEmp}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm cursor-pointer"
              >
                Transfer {selectedIds.length} Selected
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>

          <div className="border border-slate-200 rounded-2xl divide-y divide-slate-100 max-h-[430px] overflow-y-auto">
            {candidates.length === 0 ? (
              <EmptyState
                icon={ArrowLeftRight}
                title="No leads in this bucket"
                description="Select another employee or upload leads to transfer."
              />
            ) : (
              candidates.map((c) => {
                const checked = selectedIds.includes(c._id);
                return (
                  <label
                    key={c._id}
                    className={`flex items-center justify-between px-4 py-3 cursor-pointer hover:bg-slate-50 transition ${
                      checked ? "bg-indigo-50/60" : ""
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setSelectedIds((prev) =>
                            e.target.checked
                              ? [...prev, c._id]
                              : prev.filter((id) => id !== c._id)
                          )
                        }
                      />
                      <AvatarInitials name={c.name} size="sm" />
                      <div>
                        <p className="text-sm font-bold text-slate-900">
                          {c.name}
                        </p>
                        <p className="text-xs text-slate-500 font-mono">
                          {c.phone}
                        </p>
                      </div>
                    </div>
                    <StatusBadge status={c.status} />
                  </label>
                );
              })
            )}
          </div>
        </SurfaceCard>

        <SurfaceCard className="p-6">
          <h2 className="text-sm font-bold text-slate-900 mb-4">
            Transfer Audit History
          </h2>
          <div className="space-y-3 max-h-[540px] overflow-y-auto">
            {transfers.length === 0 ? (
              <EmptyState
                icon={ArrowLeftRight}
                title="No transfers yet"
                description="Audit logs appear automatically on lead reassignment."
              />
            ) : (
              transfers.map((t) => (
                <div
                  key={t._id}
                  className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200/60 text-xs"
                >
                  <p className="font-bold text-slate-900">
                    {t.candidateId?.name || "Lead"}{" "}
                    <span className="font-mono text-slate-400 font-normal">
                      ({t.candidateId?.phone})
                    </span>
                  </p>
                  <p className="text-slate-600 mt-1">
                    {t.fromEmployeeId?.name || "Unassigned"} →{" "}
                    <span className="font-bold text-indigo-600">
                      {t.toEmployeeId?.name}
                    </span>
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    {t.reason} • {formatDateTime(t.transferredAt)}
                  </p>
                </div>
              ))
            )}
          </div>
        </SurfaceCard>
      </div>
    </AppShell>
  );
}
