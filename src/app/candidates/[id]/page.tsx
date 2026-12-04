"use client";

import React, { useEffect, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  Phone,
  PhoneCall,
  Mic,
  FileSpreadsheet,
  ArrowLeftRight,
  Upload,
  Download,
  ArrowUpRight,
  Mail,
  MapPin,
  Briefcase,
  UserCheck,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { Modal } from "@/components/Modal";
import { AvatarInitials, SurfaceCard } from "@/components/UiPrimitives";
import {
  api,
  formatCurrencyINR,
  formatDateTime,
  uploadAudioToCloudinary,
} from "@/lib/client-api";

interface DetailData {
  candidate: {
    _id: string;
    name: string;
    phone: string;
    alternatePhone?: string;
    email?: string;
    city?: string;
    state?: string;
    productType?: string;
    requestedAmount?: number;
    status: string;
    totalCalls: number;
    nextFollowUpAt?: string | null;
    notes?: string;
    source?: string;
    assignedTo?: { _id: string; name: string; employeeCode: string } | null;
  };
  callLogs: Array<{
    _id: string;
    callStatus: string;
    productType?: string;
    requestedAmount?: number;
    remarks: string;
    durationSeconds: number;
    callStartedAt: string;
    followUpDate?: string;
    employeeId?: { name: string };
  }>;
  recordings: Array<{
    _id: string;
    audioUrl: string;
    originalFileName: string;
    durationSeconds: number;
    recordedAt: string;
    employeeId?: { name: string };
  }>;
  transfers: Array<{
    _id: string;
    fromEmployeeId?: { name: string } | null;
    toEmployeeId?: { name: string };
    reason: string;
    transferredAt: string;
  }>;
  fileLogins: Array<{
    _id: string;
    bankOrNbfcName: string;
    fileNumber: string;
    loginAmount: number;
    loginStatus: string;
    disbursementStatus: string;
    disbursedAmount: number;
    loginDate: string;
  }>;
}

export default function CandidateDetailPage() {
  const params = useParams<{ id: string }>();
  const [data, setData] = useState<DetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<
    "overview" | "calls" | "recordings" | "files" | "transfers"
  >("overview");

  const [callOpen, setCallOpen] = useState(false);
  const [callForm, setCallForm] = useState({
    callStatus: "Received",
    durationSeconds: "60",
    productType: "",
    requestedAmount: "",
    remarks: "",
    followUpDate: "",
  });

  const [fileOpen, setFileOpen] = useState(false);
  const [fileForm, setFileForm] = useState({
    bankOrNbfcName: "",
    fileNumber: "",
    productType: "Personal Loan",
    loginAmount: "0",
    loginStatus: "Logged In",
    disbursementStatus: "Pending",
    disbursedAmount: "0",
  });

  const [uploadingAudio, setUploadingAudio] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<DetailData>(`/api/candidates/${params.id}`);
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [params.id]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const submitCall = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedVal = Number(
      String(callForm.requestedAmount || "").replace(/[^0-9.]/g, "")
    );
    await api.post("/api/calls", {
      candidateId: params.id,
      callStatus: callForm.callStatus,
      durationSeconds: Number(callForm.durationSeconds || 0),
      ...(callForm.productType.trim()
        ? { productType: callForm.productType.trim() }
        : {}),
      ...(Number.isFinite(parsedVal) && parsedVal > 0
        ? { requestedAmount: parsedVal }
        : {}),
      remarks: callForm.remarks,
      followUpDate: callForm.followUpDate
        ? new Date(callForm.followUpDate).toISOString()
        : null,
    });
    setCallOpen(false);
    loadDetail();
  };

  const submitFileLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.post("/api/file-logins", {
      candidateId: params.id,
      bankOrNbfcName: fileForm.bankOrNbfcName,
      fileNumber: fileForm.fileNumber,
      productType: fileForm.productType,
      loginAmount: Number(fileForm.loginAmount || 0),
      loginStatus: fileForm.loginStatus,
      disbursementStatus: fileForm.disbursementStatus,
      disbursedAmount: Number(fileForm.disbursedAmount || 0),
    });
    setFileOpen(false);
    loadDetail();
  };

  const handleRecordingUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAudio(true);
    try {
      const uploaded = await uploadAudioToCloudinary(file);
      await api.post("/api/recordings", {
        candidateId: params.id,
        audioUrl: uploaded.secureUrl,
        cloudinaryPublicId: uploaded.publicId,
        durationSeconds: uploaded.duration,
        fileSizeBytes: uploaded.bytes,
        mimeType: file.type || "audio/mpeg",
        originalFileName: file.name,
      });
      loadDetail();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploadingAudio(false);
    }
  };

  const c = data?.candidate;
  const totalDisbursed = (data?.fileLogins || []).reduce(
    (acc, f) => acc + (f.disbursedAmount || 0),
    0
  );

  return (
    <AppShell
      title="Candidates"
      subtitle={c ? `Candidates / ${c.name}` : "Loading profile..."}
    >
      {loading || !c ? (
        <SurfaceCard className="p-12 text-center text-slate-400 text-xs">
          Loading candidate profile...
        </SurfaceCard>
      ) : (
        <div className="space-y-5">
          {/* Breadcrumb */}
          <div className="flex items-center gap-2 text-xs text-slate-500 px-1">
            <Link href="/candidates" className="hover:text-[#4C5CE5] font-medium">
              Candidates
            </Link>
            <span>/</span>
            <span className="font-semibold text-[#141b2d]">{c.name}</span>
          </div>

          {/* Profile Header Card (Matches Screenshot 3 & 4) */}
          <SurfaceCard className="p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <AvatarInitials name={c.name} size="lg" />
              <div>
                <div className="flex items-center gap-2.5">
                  <h2 className="text-lg font-bold text-[#141b2d]">
                    {c.name}
                  </h2>
                  <StatusBadge status={c.status} />
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  {c.phone} • {c.city || "India"} •{" "}
                  {c.assignedTo?.name || "Unassigned"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                onClick={() => {
                  setCallForm({
                    callStatus: "Received",
                    durationSeconds: "60",
                    productType: c.productType || "",
                    requestedAmount:
                      c.requestedAmount && c.requestedAmount > 0
                        ? String(c.requestedAmount)
                        : "",
                    remarks: "",
                    followUpDate: "",
                  });
                  setCallOpen(true);
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#4C5CE5] hover:bg-[#3f4ed8] text-white text-xs font-semibold shadow-sm shadow-[#4C5CE5]/25 cursor-pointer"
              >
                <PhoneCall className="w-3.5 h-3.5" />
                Log Call with {c.name.split(" ")[0]}
              </button>
              <a
                href={`tel:${c.phone}`}
                title="Dial Number"
                className="w-10 h-10 rounded-full bg-[#F3F6FC] hover:bg-[#E8ECFD] text-slate-700 flex items-center justify-center transition"
              >
                <Phone className="w-4 h-4" />
              </a>
              <button
                onClick={() => setFileOpen(true)}
                title="Add File Login"
                className="w-10 h-10 rounded-full bg-[#F3F6FC] hover:bg-[#E8ECFD] text-slate-700 flex items-center justify-center transition cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4" />
              </button>
            </div>
          </SurfaceCard>

          {/* Soft Lavender Pill Tabs (Matches Screenshot 3 & 4) */}
          <SurfaceCard className="p-2 inline-flex flex-wrap gap-1">
            {[
              { id: "overview", label: "Candidate Information" },
              { id: "calls", label: `Call History (${data.callLogs.length})` },
              {
                id: "recordings",
                label: `Recordings (${data.recordings.length})`,
              },
              { id: "files", label: `File Logins (${data.fileLogins.length})` },
              {
                id: "transfers",
                label: `Transfers (${data.transfers.length})`,
              },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id as typeof tab)}
                className={`px-4 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
                  tab === t.id
                    ? "bg-[#E8ECFD] text-[#3E4ED6]"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {t.label}
              </button>
            ))}
          </SurfaceCard>

          {tab === "overview" && (
            <div className="space-y-5">
              {/* 4 Metric Mini-Cards (Matches Screenshot 4) */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  {
                    label: "Requested Amount",
                    val: formatCurrencyINR(c.requestedAmount || 0),
                    icon: Briefcase,
                  },
                  {
                    label: "Total Calls",
                    val: `${c.totalCalls}`,
                    icon: PhoneCall,
                  },
                  {
                    label: "Files Logged",
                    val: `${data.fileLogins.length}`,
                    icon: FileSpreadsheet,
                  },
                  {
                    label: "Total Disbursed",
                    val: formatCurrencyINR(totalDisbursed),
                    icon: ArrowLeftRight,
                  },
                ].map((m) => {
                  const Icon = m.icon;
                  return (
                    <SurfaceCard key={m.label} className="p-5">
                      <div className="flex items-center justify-between mb-4">
                        <div className="flex items-center gap-2 text-xs font-medium text-slate-600">
                          <span className="w-7 h-7 rounded-full bg-[#F3F6FC] flex items-center justify-center text-slate-600">
                            <Icon className="w-3.5 h-3.5" />
                          </span>
                          {m.label}
                        </div>
                        <span className="w-6 h-6 rounded-full bg-[#F3F6FC] flex items-center justify-center text-slate-400">
                          <ArrowUpRight className="w-3 h-3" />
                        </span>
                      </div>
                      <p className="text-2xl font-semibold text-[#141b2d] tabular-nums">
                        {m.val}
                      </p>
                    </SurfaceCard>
                  );
                })}
              </div>

              {/* 2-Column Details + Concentric Rings (Matches Screenshot 3 & 4) */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <SurfaceCard className="lg:col-span-7 p-6">
                  <h3 className="text-base font-semibold text-[#141b2d] mb-5">
                    General information
                  </h3>
                  <div className="space-y-3.5 text-xs">
                    {[
                      { icon: UserCheck, k: "Assigned Agent", v: c.assignedTo?.name || "Unassigned" },
                      { icon: Phone, k: "Primary Mobile", v: c.phone },
                      { icon: Mail, k: "Email Address", v: c.email || "—" },
                      { icon: MapPin, k: "City / State", v: `${c.city || "—"} ${c.state ? `, ${c.state}` : ""}` },
                      { icon: Briefcase, k: "Product & Source", v: `${c.productType || "Personal Loan"} • ${c.source || "CRM"}` },
                      { icon: PhoneCall, k: "Next Follow-up", v: formatDateTime(c.nextFollowUpAt) },
                    ].map((row) => {
                      const Icon = row.icon;
                      return (
                        <div
                          key={row.k}
                          className="flex items-center justify-between py-1.5 border-b border-slate-100 last:border-0"
                        >
                          <span className="flex items-center gap-2.5 text-slate-500">
                            <Icon className="w-4 h-4 text-slate-400" />
                            {row.k}:
                          </span>
                          <span className="font-semibold text-[#141b2d]">
                            {row.v}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </SurfaceCard>

                <SurfaceCard className="lg:col-span-5 p-6 flex flex-col justify-between">
                  <h3 className="text-base font-semibold text-[#141b2d]">
                    Activity Summary ({data.callLogs.length + data.recordings.length + data.fileLogins.length})
                  </h3>
                  <div className="flex items-center justify-between gap-4 my-4">
                    <div className="space-y-2 text-xs">
                      <p className="text-slate-600">
                        <span className="inline-block w-2 h-2 rounded-full bg-[#4C5CE5] mr-2" />
                        Calls Logged <strong>{data.callLogs.length}</strong>
                      </p>
                      <p className="text-slate-600">
                        <span className="inline-block w-2 h-2 rounded-full bg-[#9CE094] mr-2" />
                        Recordings <strong>{data.recordings.length}</strong>
                      </p>
                      <p className="text-slate-600">
                        <span className="inline-block w-2 h-2 rounded-full bg-[#7DC5FA] mr-2" />
                        File Logins <strong>{data.fileLogins.length}</strong>
                      </p>
                      <p className="text-slate-600">
                        <span className="inline-block w-2 h-2 rounded-full bg-[#F5D08E] mr-2" />
                        Transfers <strong>{data.transfers.length}</strong>
                      </p>
                    </div>
                    {/* Concentric Multi-Ring Visual */}
                    <svg width="112" height="112" viewBox="0 0 112 112">
                      <circle cx="56" cy="56" r="48" fill="none" stroke="#EEF2FA" strokeWidth="6" />
                      <circle cx="56" cy="56" r="48" fill="none" stroke="#B7C3F8" strokeWidth="6" strokeDasharray="210 301" strokeLinecap="round" />
                      <circle cx="56" cy="56" r="36" fill="none" stroke="#EEF2FA" strokeWidth="6" />
                      <circle cx="56" cy="56" r="36" fill="none" stroke="#A7DF9E" strokeWidth="6" strokeDasharray="150 226" strokeLinecap="round" />
                      <circle cx="56" cy="56" r="24" fill="none" stroke="#EEF2FA" strokeWidth="6" />
                      <circle cx="56" cy="56" r="24" fill="none" stroke="#7DC5FA" strokeWidth="6" strokeDasharray="95 150" strokeLinecap="round" />
                    </svg>
                  </div>
                  <p className="text-xs text-slate-500 bg-[#F4F7FC] rounded-2xl p-3">
                    {c.notes || "All calling remarks and audio recordings are preserved across transfers and shift swaps."}
                  </p>
                </SurfaceCard>
              </div>
            </div>
          )}

          {tab === "calls" && (
            <SurfaceCard className="p-6 space-y-3">
              {data.callLogs.length === 0 ? (
                <p className="text-sm text-slate-400">No calls logged yet.</p>
              ) : (
                data.callLogs.map((log) => (
                  <div
                    key={log._id}
                    className="p-4 rounded-2xl bg-[#F8FAFE] flex flex-wrap justify-between gap-3"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge status={log.callStatus} />
                        {(log.productType || (log.requestedAmount || 0) > 0) && (
                          <span className="px-2.5 py-0.5 rounded-full bg-[#EEF2FF] text-[#4C5CE5] text-[11px] font-semibold">
                            {log.productType || "Product"} •{" "}
                            {formatCurrencyINR(log.requestedAmount || 0)}
                          </span>
                        )}
                        <span className="text-xs text-slate-500">
                          Duration: {log.durationSeconds}s • By{" "}
                          {log.employeeId?.name || "Staff"}
                        </span>
                      </div>
                      <p className="text-sm text-slate-800 mt-2">
                        {log.remarks || "No remarks"}
                      </p>
                    </div>
                    <div className="text-right text-xs text-slate-500">
                      <p>{formatDateTime(log.callStartedAt)}</p>
                      {log.followUpDate && (
                        <p className="text-[#4C5CE5] font-semibold mt-1">
                          Follow-up: {formatDateTime(log.followUpDate)}
                        </p>
                      )}
                    </div>
                  </div>
                ))
              )}
            </SurfaceCard>
          )}

          {tab === "recordings" && (
            <SurfaceCard className="p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#141b2d]">
                  Candidate Audio Recordings
                </h3>
                <label className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#4C5CE5] text-white text-xs font-semibold cursor-pointer hover:bg-[#3f4ed8]">
                  <Upload className="w-3.5 h-3.5" />
                  {uploadingAudio ? "Uploading..." : "Upload Audio"}
                  <input
                    type="file"
                    accept="audio/*"
                    className="hidden"
                    onChange={handleRecordingUpload}
                  />
                </label>
              </div>
              {data.recordings.length === 0 ? (
                <p className="text-sm text-slate-400">No recordings attached.</p>
              ) : (
                data.recordings.map((rec) => (
                  <div
                    key={rec._id}
                    className="p-4 rounded-2xl bg-[#F8FAFE] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-9 h-9 rounded-full bg-[#EEF2FF] text-[#4C5CE5] flex items-center justify-center">
                        <Mic className="w-4 h-4" />
                      </span>
                      <div>
                        <p className="text-sm font-semibold text-[#141b2d]">
                          {rec.originalFileName}
                        </p>
                        <p className="text-xs text-slate-500">
                          {rec.employeeId?.name} • {formatDateTime(rec.recordedAt)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <audio controls src={rec.audioUrl} className="h-9" />
                      <a
                        href={rec.audioUrl}
                        download={rec.originalFileName}
                        target="_blank"
                        rel="noreferrer"
                        className="p-2 rounded-full bg-white text-slate-700 hover:bg-slate-100 shadow-2xs"
                      >
                        <Download className="w-4 h-4" />
                      </a>
                    </div>
                  </div>
                ))
              )}
            </SurfaceCard>
          )}

          {tab === "files" && (
            <SurfaceCard className="p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#141b2d]">
                  File Login & Disbursement Records
                </h3>
                <button
                  onClick={() => setFileOpen(true)}
                  className="px-4 py-2 rounded-full bg-[#4C5CE5] text-white text-xs font-semibold cursor-pointer"
                >
                  + Add File Login
                </button>
              </div>
              {data.fileLogins.length === 0 ? (
                <p className="text-sm text-slate-400">No file logins yet.</p>
              ) : (
                data.fileLogins.map((f) => (
                  <div
                    key={f._id}
                    className="p-4 rounded-2xl bg-[#F8FAFE] flex flex-wrap justify-between gap-3"
                  >
                    <div>
                      <p className="text-sm font-bold text-[#141b2d]">
                        {f.bankOrNbfcName} — #{f.fileNumber}
                      </p>
                      <p className="text-xs text-slate-500">
                        Login: {formatCurrencyINR(f.loginAmount)} • Disbursed:{" "}
                        {formatCurrencyINR(f.disbursedAmount)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={f.loginStatus} />
                      <StatusBadge status={f.disbursementStatus} />
                    </div>
                  </div>
                ))
              )}
            </SurfaceCard>
          )}

          {tab === "transfers" && (
            <SurfaceCard className="p-6 space-y-3">
              {data.transfers.length === 0 ? (
                <p className="text-sm text-slate-400">
                  No assignment/transfer history.
                </p>
              ) : (
                data.transfers.map((t) => (
                  <div
                    key={t._id}
                    className="p-4 rounded-2xl bg-[#F8FAFE] text-xs"
                  >
                    <p className="font-semibold text-[#141b2d]">
                      {t.fromEmployeeId?.name || "Unassigned"} →{" "}
                      {t.toEmployeeId?.name || "Employee"}
                    </p>
                    <p className="text-slate-500 mt-1">
                      Reason: {t.reason} • {formatDateTime(t.transferredAt)}
                    </p>
                  </div>
                ))
              )}
            </SurfaceCard>
          )}
        </div>
      )}

      <Modal
        open={callOpen}
        onClose={() => setCallOpen(false)}
        title="Log Call Activity"
      >
        <form onSubmit={submitCall} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <select
              value={callForm.callStatus}
              onChange={(e) =>
                setCallForm({ ...callForm, callStatus: e.target.value })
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
              value={callForm.durationSeconds}
              onChange={(e) =>
                setCallForm({ ...callForm, durationSeconds: e.target.value })
              }
              placeholder="Duration (sec)"
              className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <div className="p-3 rounded-2xl bg-[#F8FAFE] border border-slate-200/80 space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Product / Loan Type
                </label>
                <input
                  value={callForm.productType}
                  onChange={(e) =>
                    setCallForm({ ...callForm, productType: e.target.value })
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
                  value={callForm.requestedAmount}
                  onChange={(e) =>
                    setCallForm({
                      ...callForm,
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
                    setCallForm({ ...callForm, productType: prod })
                  }
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition ${
                    callForm.productType === prod
                      ? "bg-[#4C5CE5] text-white"
                      : "bg-white border border-slate-200 text-slate-600 hover:bg-[#EEF2FF]"
                  }`}
                >
                  {prod}
                </button>
              ))}
            </div>
          </div>
          <textarea
            rows={3}
            value={callForm.remarks}
            onChange={(e) =>
              setCallForm({ ...callForm, remarks: e.target.value })
            }
            placeholder="Remarks..."
            className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
          />
          <input
            type="datetime-local"
            value={callForm.followUpDate}
            onChange={(e) =>
              setCallForm({ ...callForm, followUpDate: e.target.value })
            }
            className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button
              type="submit"
              className="px-5 py-2.5 rounded-full bg-[#4C5CE5] text-white text-sm font-semibold"
            >
              Save Call
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={fileOpen}
        onClose={() => setFileOpen(false)}
        title="Add File Login"
      >
        <form onSubmit={submitFileLogin} className="space-y-3">
          <input
            required
            placeholder="Bank / NBFC Name"
            value={fileForm.bankOrNbfcName}
            onChange={(e) =>
              setFileForm({ ...fileForm, bankOrNbfcName: e.target.value })
            }
            className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
          />
          <input
            required
            placeholder="File Number"
            value={fileForm.fileNumber}
            onChange={(e) =>
              setFileForm({ ...fileForm, fileNumber: e.target.value })
            }
            className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
          />
          <input
            type="number"
            required
            placeholder="Login Amount"
            value={fileForm.loginAmount}
            onChange={(e) =>
              setFileForm({ ...fileForm, loginAmount: e.target.value })
            }
            className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
          />
          <div className="flex justify-end">
            <button
              type="submit"
              className="px-5 py-2.5 rounded-full bg-[#4C5CE5] text-white text-sm font-semibold"
            >
              Save File Login
            </button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
