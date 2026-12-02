"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { Plus, Edit3, Trash2, FileSpreadsheet } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { Modal } from "@/components/Modal";
import { AvatarInitials, EmptyState, SurfaceCard } from "@/components/UiPrimitives";
import { api, formatCurrencyINR, formatDateTime } from "@/lib/client-api";

interface FileRow {
  _id: string;
  candidateId?: { _id: string; name: string; phone: string };
  employeeId?: { name: string; employeeCode: string };
  bankOrNbfcName: string;
  fileNumber: string;
  productType: string;
  loginAmount: number;
  loginDate: string;
  loginStatus: string;
  disbursementStatus: string;
  disbursedAmount: number;
  remarks?: string;
}

interface CandidateOption {
  _id: string;
  name: string;
  phone: string;
}

const LOGIN_STATUSES = [
  "Logged In",
  "Under Process",
  "Query Raised",
  "Approved",
  "Rejected",
];
const DISBURSE_STATUSES = [
  "Pending",
  "Partially Disbursed",
  "Disbursed",
  "Cancelled",
];

export default function FileLoginsPage() {
  const [files, setFiles] = useState<FileRow[]>([]);
  const [candidates, setCandidates] = useState<CandidateOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<FileRow | null>(null);
  const [formError, setFormError] = useState("");
  const [form, setForm] = useState({
    candidateId: "",
    bankOrNbfcName: "",
    fileNumber: "",
    productType: "Personal Loan",
    loginAmount: "0",
    loginStatus: "Logged In",
    disbursementStatus: "Pending",
    disbursedAmount: "0",
    remarks: "",
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [fRes, cRes] = await Promise.all([
        api.get<{ files: FileRow[] }>("/api/file-logins"),
        api.get<{ candidates: CandidateOption[] }>("/api/candidates?limit=100"),
      ]);
      setFiles(fRes.files);
      setCandidates(cRes.candidates);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openCreate = () => {
    setEditing(null);
    setFormError("");
    setForm({
      candidateId: "",
      bankOrNbfcName: "",
      fileNumber: "",
      productType: "Personal Loan",
      loginAmount: "0",
      loginStatus: "Logged In",
      disbursementStatus: "Pending",
      disbursedAmount: "0",
      remarks: "",
    });
    setModalOpen(true);
  };

  const openEdit = (f: FileRow) => {
    setEditing(f);
    setFormError("");
    setForm({
      candidateId: f.candidateId?._id || "",
      bankOrNbfcName: f.bankOrNbfcName,
      fileNumber: f.fileNumber,
      productType: f.productType,
      loginAmount: String(f.loginAmount),
      loginStatus: f.loginStatus,
      disbursementStatus: f.disbursementStatus,
      disbursedAmount: String(f.disbursedAmount),
      remarks: f.remarks || "",
    });
    setModalOpen(true);
  };

  const saveFile = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    try {
      const payload = {
        ...form,
        loginAmount: Number(form.loginAmount || 0),
        disbursedAmount: Number(form.disbursedAmount || 0),
      };
      if (editing) {
        await api.patch(`/api/file-logins/${editing._id}`, payload);
      } else {
        await api.post("/api/file-logins", payload);
      }
      setModalOpen(false);
      loadData();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Failed to save file login"
      );
    }
  };

  const deleteFile = async (id: string) => {
    if (!confirm("Delete this file login record?")) return;
    await api.delete(`/api/file-logins/${id}`);
    loadData();
  };

  const totalLoginAmt = files.reduce((acc, f) => acc + (f.loginAmount || 0), 0);
  const totalDisbursedAmt = files.reduce(
    (acc, f) => acc + (f.disbursedAmount || 0),
    0
  );

  return (
    <AppShell
      title="File Login & Disbursement Tracker"
      subtitle={`${files.length} files logged in • Total Disbursed: ${formatCurrencyINR(totalDisbursedAmt)}`}
      actions={
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 text-white text-xs font-bold hover:from-indigo-700 hover:to-violet-700 shadow-sm cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          New File Login
        </button>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <SurfaceCard className="p-5">
          <p className="text-xs text-slate-500 font-bold uppercase tracking-wider">
            Total Logged-In Files
          </p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
            {files.length}
          </p>
        </SurfaceCard>
        <SurfaceCard className="p-5">
          <p className="text-xs text-slate-500 font-bold uppercase tracking-wider">
            Total Login Value
          </p>
          <p className="text-2xl font-extrabold text-indigo-600 mt-1 tabular-nums">
            {formatCurrencyINR(totalLoginAmt)}
          </p>
        </SurfaceCard>
        <SurfaceCard className="p-5">
          <p className="text-xs text-slate-500 font-bold uppercase tracking-wider">
            Total Disbursed Value
          </p>
          <p className="text-2xl font-extrabold text-emerald-600 mt-1 tabular-nums">
            {formatCurrencyINR(totalDisbursedAmt)}
          </p>
        </SurfaceCard>
      </div>

      <SurfaceCard className="overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50/90 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200/80">
            <tr>
              <th className="py-3.5 px-5">Candidate</th>
              <th className="py-3.5 px-4">Bank / File No</th>
              <th className="py-3.5 px-4">Employee</th>
              <th className="py-3.5 px-4">Login Amt</th>
              <th className="py-3.5 px-4">Login Status</th>
              <th className="py-3.5 px-4">Disbursement</th>
              <th className="py-3.5 px-5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-slate-400 text-xs">
                  Loading file logins...
                </td>
              </tr>
            ) : files.length === 0 ? (
              <tr>
                <td colSpan={7}>
                  <EmptyState
                    icon={FileSpreadsheet}
                    title="No file logins yet"
                    description="Create a file login record to track bank processing and disbursements."
                  />
                </td>
              </tr>
            ) : (
              files.map((f) => (
                <tr key={f._id} className="hover:bg-slate-50/70">
                  <td className="py-3.5 px-5">
                    <div className="flex items-center gap-3">
                      <AvatarInitials
                        name={f.candidateId?.name || "C"}
                        size="sm"
                      />
                      <div>
                        {f.candidateId ? (
                          <Link
                            href={`/candidates/${f.candidateId._id}`}
                            className="font-bold text-slate-900 hover:text-indigo-600 text-xs"
                          >
                            {f.candidateId.name}
                          </Link>
                        ) : (
                          "Candidate"
                        )}
                        <p className="text-[11px] text-slate-400 font-mono">
                          {f.candidateId?.phone}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-xs">
                    <p className="font-bold text-slate-900">
                      {f.bankOrNbfcName}
                    </p>
                    <p className="text-slate-500">
                      #{f.fileNumber} • {f.productType}
                    </p>
                  </td>
                  <td className="py-3.5 px-4 text-xs">
                    <p className="font-semibold">{f.employeeId?.name}</p>
                    <p className="text-[11px] text-slate-400">
                      {formatDateTime(f.loginDate)}
                    </p>
                  </td>
                  <td className="py-3.5 px-4 text-xs font-bold tabular-nums">
                    {formatCurrencyINR(f.loginAmount)}
                  </td>
                  <td className="py-3.5 px-4">
                    <StatusBadge status={f.loginStatus} />
                  </td>
                  <td className="py-3.5 px-4 text-xs">
                    <StatusBadge status={f.disbursementStatus} />
                    <p className="text-slate-800 font-bold mt-1 tabular-nums">
                      {formatCurrencyINR(f.disbursedAmount)}
                    </p>
                  </td>
                  <td className="py-3.5 px-5">
                    <div className="flex justify-end gap-1.5">
                      <button
                        onClick={() => openEdit(f)}
                        className="p-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => deleteFile(f._id)}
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
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Update File Login / Disbursement" : "Log New File"}
      >
        {formError && (
          <div className="mb-3 p-3 rounded-xl bg-[#FDECEC] text-[#D93025] text-xs font-semibold">
            {formError}
          </div>
        )}
        <form onSubmit={saveFile} className="space-y-4">
          {!editing && (
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Candidate *
              </label>
              <select
                required
                value={form.candidateId}
                onChange={(e) =>
                  setForm({ ...form, candidateId: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
              >
                <option value="">Select Candidate</option>
                {candidates.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.name} ({c.phone})
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Bank / NBFC Name *
              </label>
              <input
                required
                value={form.bankOrNbfcName}
                onChange={(e) =>
                  setForm({ ...form, bankOrNbfcName: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                File Number *
              </label>
              <input
                required
                value={form.fileNumber}
                onChange={(e) =>
                  setForm({ ...form, fileNumber: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Login Amount (INR)
              </label>
              <input
                type="number"
                min={0}
                value={form.loginAmount}
                onChange={(e) =>
                  setForm({ ...form, loginAmount: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Login Status
              </label>
              <select
                value={form.loginStatus}
                onChange={(e) =>
                  setForm({ ...form, loginStatus: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
              >
                {LOGIN_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Disbursement Status
              </label>
              <select
                value={form.disbursementStatus}
                onChange={(e) =>
                  setForm({ ...form, disbursementStatus: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
              >
                {DISBURSE_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Disbursed Amount (INR)
              </label>
              <input
                type="number"
                min={0}
                value={form.disbursedAmount}
                onChange={(e) =>
                  setForm({ ...form, disbursedAmount: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-bold"
            >
              {editing ? "Update Record" : "Save File Login"}
            </button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
