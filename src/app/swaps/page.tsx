"use client";

import React, { useEffect, useState, useCallback } from "react";
import { RefreshCw, RotateCcw } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { EmptyState, SurfaceCard } from "@/components/UiPrimitives";
import { api, formatDateTime } from "@/lib/client-api";

interface Emp {
  _id: string;
  name: string;
  employeeCode: string;
  isActive: boolean;
  metrics?: { assignedCandidates: number };
}

interface Cand {
  _id: string;
  name: string;
  phone: string;
  status: string;
}

interface SwapRecord {
  _id: string;
  employee1Id?: { name: string; employeeCode: string };
  employee2Id?: { name: string; employeeCode: string };
  emp1ToEmp2Count: number;
  emp2ToEmp1Count: number;
  reason: string;
  status: string;
  swappedAt: string;
}

export default function SwapsPage() {
  const [employees, setEmployees] = useState<Emp[]>([]);
  const [emp1, setEmp1] = useState("");
  const [emp2, setEmp2] = useState("");
  const [emp1List, setEmp1List] = useState<Cand[]>([]);
  const [emp2List, setEmp2List] = useState<Cand[]>([]);
  const [emp1Selected, setEmp1Selected] = useState<string[]>([]);
  const [emp2Selected, setEmp2Selected] = useState<string[]>([]);
  const [reason, setReason] = useState("Shift swap & workload redistribution");
  const [swapMode, setSwapMode] = useState<"manual" | "count">("manual");
  const [emp1Count, setEmp1Count] = useState("10");
  const [emp2Count, setEmp2Count] = useState("10");
  const [emp1Search, setEmp1Search] = useState("");
  const [emp2Search, setEmp2Search] = useState("");
  const [swaps, setSwaps] = useState<SwapRecord[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const loadMeta = useCallback(async () => {
    const [eRes, sRes] = await Promise.all([
      api.get<{ employees: Emp[] }>("/api/employees?role=employee&activeOnly=true"),
      api.get<{ swaps: SwapRecord[] }>("/api/swaps"),
    ]);
    setEmployees(eRes.employees);
    setSwaps(sRes.swaps);
  }, []);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    if (!emp1) {
      setEmp1List([]);
      setEmp1Selected([]);
      return;
    }
    api
      .get<{ candidates: Cand[] }>(`/api/candidates?limit=100&assignedTo=${emp1}`)
      .then((r) => {
        setEmp1List(r.candidates);
        setEmp1Selected([]);
      });
  }, [emp1]);

  useEffect(() => {
    if (!emp2) {
      setEmp2List([]);
      setEmp2Selected([]);
      return;
    }
    api
      .get<{ candidates: Cand[] }>(`/api/candidates?limit=100&assignedTo=${emp2}`)
      .then((r) => {
        setEmp2List(r.candidates);
        setEmp2Selected([]);
      });
  }, [emp2]);

  const executeSwap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emp1 || !emp2 || emp1 === emp2) return;
    if (
      swapMode === "manual" &&
      emp1Selected.length === 0 &&
      emp2Selected.length === 0
    ) {
      alert("Select leads from at least one employee to exchange.");
      return;
    }
    setSubmitting(true);
    try {
      await api.post("/api/swaps", {
        employee1Id: emp1,
        employee2Id: emp2,
        emp1CandidateIds: swapMode === "manual" ? emp1Selected : [],
        emp2CandidateIds: swapMode === "manual" ? emp2Selected : [],
        emp1Count: swapMode === "count" ? Number(emp1Count || 0) : 0,
        emp2Count: swapMode === "count" ? Number(emp2Count || 0) : 0,
        reason,
      });
      await loadMeta();
      if (emp1) {
        const r1 = await api.get<{ candidates: Cand[] }>(
          `/api/candidates?limit=100&assignedTo=${emp1}`
        );
        setEmp1List(r1.candidates);
        setEmp1Selected([]);
      }
      if (emp2) {
        const r2 = await api.get<{ candidates: Cand[] }>(
          `/api/candidates?limit=100&assignedTo=${emp2}`
        );
        setEmp2List(r2.candidates);
        setEmp2Selected([]);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const reverseSwap = async (id: string) => {
    if (!confirm("Reverse this swap and restore original lead owners?")) return;
    await api.post(`/api/swaps/${id}/reverse`);
    loadMeta();
  };

  return (
    <AppShell
      title="Swap Shift & Data Exchange"
      subtitle="Bidirectional lead exchange between employees while preserving calling history & remarks"
    >
      <SurfaceCard className="p-6 mb-6">
        <form onSubmit={executeSwap} className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Employee 1
              </label>
              <select
                required
                value={emp1}
                onChange={(e) => setEmp1(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
              >
                <option value="">Select Employee 1</option>
                {employees.map((e) => (
                  <option key={e._id} value={e._id}>
                    {e.name} ({e.metrics?.assignedCandidates ?? 0} leads)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Employee 2
              </label>
              <select
                required
                value={emp2}
                onChange={(e) => setEmp2(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
              >
                <option value="">Select Employee 2</option>
                {employees
                  .filter((e) => e._id !== emp1)
                  .map((e) => (
                    <option key={e._id} value={e._id}>
                      {e.name} ({e.metrics?.assignedCandidates ?? 0} leads)
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Swap Reason *
              </label>
              <input
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>
          </div>

          <div className="inline-flex p-1 rounded-full bg-[#F3F6FC]">
            <button
              type="button"
              onClick={() => setSwapMode("manual")}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                swapMode === "manual"
                  ? "bg-[#E8ECFD] text-[#4C5CE5]"
                  : "text-slate-500"
              }`}
            >
              Select Specific Leads
            </button>
            <button
              type="button"
              onClick={() => setSwapMode("count")}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                swapMode === "count"
                  ? "bg-[#E8ECFD] text-[#4C5CE5]"
                  : "text-slate-500"
              }`}
            >
              Bulk Count Redistribution
            </button>
          </div>

          {swapMode === "count" ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-2xl bg-[#F8FAFE]">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Number of leads to move from Employee 1 → Employee 2
                </label>
                <input
                  type="number"
                  min={0}
                  value={emp1Count}
                  onChange={(e) => setEmp1Count(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm"
                />
              </div>
              <div className="p-4 rounded-2xl bg-[#F8FAFE]">
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Number of leads to move from Employee 2 → Employee 1
                </label>
                <input
                  type="number"
                  min={0}
                  value={emp2Count}
                  onChange={(e) => setEmp2Count(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50/40">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-xs font-bold text-slate-800">
                    Emp 1 → Emp 2 ({emp1Selected.length} selected)
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setEmp1Selected(
                        emp1Selected.length === emp1List.length
                          ? []
                          : emp1List.map((c) => c._id)
                      )
                    }
                    className="text-xs text-indigo-600 font-bold cursor-pointer"
                  >
                    Toggle All
                  </button>
                </div>
                <input
                  value={emp1Search}
                  onChange={(e) => setEmp1Search(e.target.value)}
                  placeholder="Filter by name or phone..."
                  className="w-full px-3 py-1.5 mb-2 rounded-xl border border-slate-200 bg-white text-xs"
                />
                <div className="max-h-60 overflow-y-auto divide-y divide-slate-200/60">
                  {emp1List
                    .filter(
                      (c) =>
                        !emp1Search ||
                        c.name.toLowerCase().includes(emp1Search.toLowerCase()) ||
                        c.phone.includes(emp1Search)
                    )
                    .map((c) => (
                      <label
                        key={c._id}
                        className="flex items-center justify-between py-2.5 text-xs cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={emp1Selected.includes(c._id)}
                            onChange={(e) =>
                              setEmp1Selected((prev) =>
                                e.target.checked
                                  ? [...prev, c._id]
                                  : prev.filter((id) => id !== c._id)
                              )
                            }
                          />
                          <span className="font-bold text-slate-800">{c.name}</span>
                          <span className="text-slate-400 font-mono">{c.phone}</span>
                        </div>
                        <StatusBadge status={c.status} />
                      </label>
                    ))}
                </div>
              </div>

              <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50/40">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-xs font-bold text-slate-800">
                    Emp 2 → Emp 1 ({emp2Selected.length} selected)
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setEmp2Selected(
                        emp2Selected.length === emp2List.length
                          ? []
                          : emp2List.map((c) => c._id)
                      )
                    }
                    className="text-xs text-indigo-600 font-bold cursor-pointer"
                  >
                    Toggle All
                  </button>
                </div>
                <input
                  value={emp2Search}
                  onChange={(e) => setEmp2Search(e.target.value)}
                  placeholder="Filter by name or phone..."
                  className="w-full px-3 py-1.5 mb-2 rounded-xl border border-slate-200 bg-white text-xs"
                />
                <div className="max-h-60 overflow-y-auto divide-y divide-slate-200/60">
                  {emp2List
                    .filter(
                      (c) =>
                        !emp2Search ||
                        c.name.toLowerCase().includes(emp2Search.toLowerCase()) ||
                        c.phone.includes(emp2Search)
                    )
                    .map((c) => (
                      <label
                        key={c._id}
                        className="flex items-center justify-between py-2.5 text-xs cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={emp2Selected.includes(c._id)}
                            onChange={(e) =>
                              setEmp2Selected((prev) =>
                                e.target.checked
                                  ? [...prev, c._id]
                                  : prev.filter((id) => id !== c._id)
                              )
                            }
                          />
                          <span className="font-bold text-slate-800">{c.name}</span>
                          <span className="text-slate-400 font-mono">{c.phone}</span>
                        </div>
                        <StatusBadge status={c.status} />
                      </label>
                    ))}
                </div>
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white text-xs font-bold shadow-sm cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Execute Swap Shift Exchange
            </button>
          </div>
        </form>
      </SurfaceCard>

      <SurfaceCard className="p-6">
        <h2 className="text-sm font-bold text-slate-900 mb-4">
          Swap Shift Audit Log
        </h2>
        <div className="space-y-3">
          {swaps.length === 0 ? (
            <EmptyState
              icon={RefreshCw}
              title="No swap shifts yet"
              description="Exchange leads between two employees above to balance workloads."
            />
          ) : (
            swaps.map((s) => (
              <div
                key={s._id}
                className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200/60 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <p className="text-sm font-bold text-slate-900">
                    {s.employee1Id?.name} ({s.emp1ToEmp2Count} leads) ↔{" "}
                    {s.employee2Id?.name} ({s.emp2ToEmp1Count} leads)
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    {s.reason} • {formatDateTime(s.swappedAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={s.status} />
                  {s.status === "completed" && (
                    <button
                      onClick={() => reverseSwap(s._id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reverse
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </SurfaceCard>
    </AppShell>
  );
}
