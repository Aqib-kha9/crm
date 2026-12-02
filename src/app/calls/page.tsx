"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { PhoneCall, CheckCircle2, Trash2, Edit3, Clock } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { Modal } from "@/components/Modal";
import { AvatarInitials, EmptyState, SurfaceCard } from "@/components/UiPrimitives";
import { api, formatDateTime } from "@/lib/client-api";

interface CallRow {
  _id: string;
  candidateId?: { _id: string; name: string; phone: string; status: string };
  employeeId?: { _id: string; name: string; employeeCode: string };
  callStatus: string;
  remarks: string;
  durationSeconds: number;
  callStartedAt: string;
  followUpDate?: string | null;
  followUpNotes?: string;
  followUpCompleted: boolean;
}

export default function CallsPage() {
  const [calls, setCalls] = useState<CallRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [followUpsOnly, setFollowUpsOnly] = useState(false);
  const [statusFilter, setStatusFilter] = useState("");
  const [editing, setEditing] = useState<CallRow | null>(null);
  const [editError, setEditError] = useState("");
  const [editForm, setEditForm] = useState({
    callStatus: "Received",
    remarks: "",
    durationSeconds: "0",
    followUpDate: "",
    followUpNotes: "",
  });

  const loadCalls = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: "50" });
      if (followUpsOnly) qs.set("followUpsOnly", "true");
      if (statusFilter) qs.set("callStatus", statusFilter);
      const res = await api.get<{ calls: CallRow[] }>(`/api/calls?${qs.toString()}`);
      setCalls(res.calls);
    } finally {
      setLoading(false);
    }
  }, [followUpsOnly, statusFilter]);

  useEffect(() => {
    loadCalls();
  }, [loadCalls]);

  const markFollowUpDone = async (id: string) => {
    await api.patch(`/api/calls/${id}`, { followUpCompleted: true });
    loadCalls();
  };

  const deleteCall = async (id: string) => {
    if (!confirm("Delete this call log?")) return;
    await api.delete(`/api/calls/${id}`);
    loadCalls();
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setEditError("");
    try {
      await api.patch(`/api/calls/${editing._id}`, {
        callStatus: editForm.callStatus,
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

  return (
    <AppShell
      title="Calling & Follow-up Queue"
      subtitle="Monitor call outcomes, durations, conversation remarks, and scheduled callbacks"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="inline-flex p-1 rounded-2xl bg-white border border-slate-200/80 shadow-2xs">
          <button
            onClick={() => setFollowUpsOnly(false)}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
              !followUpsOnly
                ? "bg-slate-900 text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            All Call Logs
          </button>
          <button
            onClick={() => setFollowUpsOnly(true)}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
              followUpsOnly
                ? "bg-indigo-600 text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            Pending Follow-ups
          </button>
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold shadow-2xs"
        >
          <option value="">All Call Outcomes</option>
          {[
            "Received",
            "Not Received",
            "Busy",
            "Switched Off",
            "Call Back",
            "Interested",
            "Not Interested",
            "Other",
          ].map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      <SurfaceCard className="overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50/90 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200/80">
            <tr>
              <th className="py-3.5 px-5">Candidate</th>
              <th className="py-3.5 px-4">Agent & Time</th>
              <th className="py-3.5 px-4">Outcome</th>
              <th className="py-3.5 px-4">Duration</th>
              <th className="py-3.5 px-4">Remarks</th>
              <th className="py-3.5 px-4">Follow-up</th>
              <th className="py-3.5 px-5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-slate-400 text-xs">
                  Loading call history...
                </td>
              </tr>
            ) : calls.length === 0 ? (
              <tr>
                <td colSpan={7}>
                  <EmptyState
                    icon={PhoneCall}
                    title="No call logs found"
                    description="Log calls from the Candidates page or the Flutter mobile dialer."
                  />
                </td>
              </tr>
            ) : (
              calls.map((c) => (
                <tr key={c._id} className="hover:bg-slate-50/70">
                  <td className="py-3.5 px-5">
                    <div className="flex items-center gap-3">
                      <AvatarInitials
                        name={c.candidateId?.name || "Lead"}
                        size="sm"
                      />
                      <div>
                        {c.candidateId ? (
                          <Link
                            href={`/candidates/${c.candidateId._id}`}
                            className="font-bold text-slate-900 hover:text-indigo-600 text-xs"
                          >
                            {c.candidateId.name}
                          </Link>
                        ) : (
                          "Candidate"
                        )}
                        <p className="text-[11px] text-slate-500 font-mono">
                          {c.candidateId?.phone}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-xs">
                    <p className="font-semibold text-slate-800">
                      {c.employeeId?.name}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {formatDateTime(c.callStartedAt)}
                    </p>
                  </td>
                  <td className="py-3.5 px-4">
                    <StatusBadge status={c.callStatus} />
                  </td>
                  <td className="py-3.5 px-4 text-xs font-bold tabular-nums">
                    {c.durationSeconds}s
                  </td>
                  <td className="py-3.5 px-4 text-xs text-slate-700 max-w-xs truncate">
                    {c.remarks || "—"}
                  </td>
                  <td className="py-3.5 px-4 text-xs">
                    {c.followUpDate ? (
                      <div>
                        <p
                          className={
                            c.followUpCompleted
                              ? "line-through text-slate-400"
                              : "text-indigo-600 font-bold"
                          }
                        >
                          {formatDateTime(c.followUpDate)}
                        </p>
                        {c.followUpNotes && (
                          <p className="text-[11px] text-slate-500">
                            {c.followUpNotes}
                          </p>
                        )}
                      </div>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="py-3.5 px-5">
                    <div className="flex justify-end gap-1.5">
                      {c.followUpDate && !c.followUpCompleted && (
                        <button
                          onClick={() => markFollowUpDone(c._id)}
                          title="Mark Follow-up Done"
                          className="p-2 rounded-xl bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        onClick={() => {
                          setEditing(c);
                          setEditError("");
                          let localDt = "";
                          if (c.followUpDate) {
                            const d = new Date(c.followUpDate);
                            localDt = new Date(
                              d.getTime() - d.getTimezoneOffset() * 60000
                            )
                              .toISOString()
                              .slice(0, 16);
                          }
                          setEditForm({
                            callStatus: c.callStatus,
                            remarks: c.remarks || "",
                            durationSeconds: String(c.durationSeconds || 0),
                            followUpDate: localDt,
                            followUpNotes: c.followUpNotes || "",
                          });
                        }}
                        className="p-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => deleteCall(c._id)}
                        className="p-2 rounded-xl bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </SurfaceCard>

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title="Edit Call Log"
      >
        {editError && (
          <div className="mb-3 p-3 rounded-xl bg-[#FDECEC] text-[#D93025] text-xs font-semibold">
            {editError}
          </div>
        )}
        <form onSubmit={saveEdit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <select
              value={editForm.callStatus}
              onChange={(e) =>
                setEditForm({ ...editForm, callStatus: e.target.value })
              }
              className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
            >
              {[
                "Received",
                "Not Received",
                "Busy",
                "Switched Off",
                "Call Back",
                "Interested",
                "Not Interested",
                "Other",
              ].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={0}
              value={editForm.durationSeconds}
              onChange={(e) =>
                setEditForm({ ...editForm, durationSeconds: e.target.value })
              }
              className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <textarea
            rows={3}
            value={editForm.remarks}
            onChange={(e) =>
              setEditForm({ ...editForm, remarks: e.target.value })
            }
            className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
          />
          <input
            type="datetime-local"
            value={editForm.followUpDate}
            onChange={(e) =>
              setEditForm({ ...editForm, followUpDate: e.target.value })
            }
            className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-bold"
            >
              Update Call Log
            </button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
