"use client";

import React, { useEffect, useState, useCallback } from "react";
import { Download } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { SurfaceCard } from "@/components/UiPrimitives";
import {
  api,
  exportToCsv,
  formatCurrencyINR,
  formatDateTime,
} from "@/lib/client-api";

interface ReportsResponse {
  period: string;
  callingByStatus: Array<{
    _id: string;
    count: number;
    totalDurationSeconds: number;
  }>;
  employeeCallingReport: Array<{
    _id: string;
    name: string;
    employeeCode: string;
    totalCalls: number;
    receivedCalls: number;
    notReceivedCalls: number;
    interestedCalls: number;
    filesLoggedIn: number;
    disbursedFiles: number;
    disbursedAmount: number;
  }>;
  candidateStatusReport: Array<{ _id: string; count: number }>;
  transferReport: Array<{
    _id: string;
    candidateId?: { name: string; phone: string };
    fromEmployeeId?: { name: string } | null;
    toEmployeeId?: { name: string };
    reason: string;
    transferredAt: string;
  }>;
  swapReport: Array<{
    _id: string;
    employee1Id?: { name: string };
    employee2Id?: { name: string };
    emp1ToEmp2Count: number;
    emp2ToEmp1Count: number;
    reason?: string;
    status: string;
    swappedAt: string;
  }>;
  fileLoginReport: Array<{
    _id: string;
    candidateId?: { name: string };
    employeeId?: { name: string };
    bankOrNbfcName: string;
    fileNumber: string;
    loginAmount: number;
    loginStatus: string;
    disbursementStatus: string;
    disbursedAmount: number;
  }>;
  attendanceReport: Array<{
    _id: string;
    dateKey: string;
    employeeId?: { name: string; employeeCode: string };
    status: string;
    isLate: boolean;
    lateByMinutes: number;
    workingMinutes: number;
  }>;
  recordingsCount: number;
  recordingsReport?: Array<{
    _id: string;
    candidateId?: { name: string; phone: string };
    employeeId?: { name: string; employeeCode: string };
    originalFileName: string;
    durationSeconds: number;
    recordedAt: string;
    audioUrl: string;
  }>;
}

export default function ReportsPage() {
  const [period, setPeriod] = useState<"daily" | "weekly" | "monthly" | "custom">(
    "monthly"
  );
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [tab, setTab] = useState<
    | "calling"
    | "status"
    | "files"
    | "attendance"
    | "transfers"
    | "swaps"
    | "recordings"
  >("calling");
  const [data, setData] = useState<ReportsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ period });
      if (period === "custom" && startDate) qs.set("startDate", startDate);
      if (period === "custom" && endDate) qs.set("endDate", endDate);
      const res = await api.get<ReportsResponse>(`/api/reports?${qs.toString()}`);
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [period, startDate, endDate]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const handleExport = () => {
    if (!data) return;
    if (tab === "calling") {
      exportToCsv(
        `employee-calling-report-${period}.csv`,
        data.employeeCallingReport.map((r) => ({
          Employee: r.name,
          Code: r.employeeCode,
          TotalCalls: r.totalCalls,
          Received: r.receivedCalls,
          NotReceived: r.notReceivedCalls,
          Interested: r.interestedCalls,
          FilesLoggedIn: r.filesLoggedIn,
          DisbursedFiles: r.disbursedFiles,
          DisbursedAmount: r.disbursedAmount,
        }))
      );
    } else if (tab === "status") {
      exportToCsv(
        `candidate-status-report-${period}.csv`,
        data.candidateStatusReport.map((s) => ({
          Status: s._id,
          Count: s.count,
        }))
      );
    } else if (tab === "attendance") {
      exportToCsv(
        `attendance-report-${period}.csv`,
        data.attendanceReport.map((a) => ({
          Date: a.dateKey,
          Employee: a.employeeId?.name || "",
          Status: a.status,
          Late: a.isLate ? "Yes" : "No",
          LateMinutes: a.lateByMinutes,
          WorkingMinutes: a.workingMinutes,
        }))
      );
    } else if (tab === "files") {
      exportToCsv(
        `file-disbursement-report-${period}.csv`,
        data.fileLoginReport.map((f) => ({
          Candidate: f.candidateId?.name || "",
          Employee: f.employeeId?.name || "",
          Bank: f.bankOrNbfcName,
          FileNumber: f.fileNumber,
          LoginAmount: f.loginAmount,
          LoginStatus: f.loginStatus,
          DisbursementStatus: f.disbursementStatus,
          DisbursedAmount: f.disbursedAmount,
        }))
      );
    } else if (tab === "transfers") {
      exportToCsv(
        `transfers-report-${period}.csv`,
        data.transferReport.map((t) => ({
          Candidate: t.candidateId?.name || "",
          From: t.fromEmployeeId?.name || "Unassigned",
          To: t.toEmployeeId?.name || "",
          Reason: t.reason,
          Date: t.transferredAt,
        }))
      );
    } else if (tab === "swaps") {
      exportToCsv(
        `swaps-report-${period}.csv`,
        data.swapReport.map((s) => ({
          Employee1: s.employee1Id?.name || "",
          Emp1ToEmp2Count: s.emp1ToEmp2Count,
          Employee2: s.employee2Id?.name || "",
          Emp2ToEmp1Count: s.emp2ToEmp1Count,
          Reason: s.reason || "",
          Status: s.status,
          SwappedAt: s.swappedAt,
        }))
      );
    } else if (tab === "recordings") {
      exportToCsv(
        `recordings-report-${period}.csv`,
        (data.recordingsReport || []).map((r) => ({
          Candidate: r.candidateId?.name || "",
          Phone: r.candidateId?.phone || "",
          Employee: r.employeeId?.name || "",
          FileName: r.originalFileName,
          DurationSeconds: r.durationSeconds,
          RecordedAt: r.recordedAt,
          AudioURL: r.audioUrl,
        }))
      );
    }
  };

  return (
    <AppShell
      title="Reports & Analytics"
      subtitle={`Daily, weekly, monthly & custom reports • ${data?.recordingsCount ?? 0} call recordings in range`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-1 rounded-full bg-white shadow-2xs">
            {(["daily", "weekly", "monthly", "custom"] as const).map((p) => (
              <button
                key={p}
                onClick={() => setPeriod(p)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold capitalize transition cursor-pointer ${
                  period === p
                    ? "bg-[#E8ECFD] text-[#4C5CE5]"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {p}
              </button>
            ))}
          </div>
          {period === "custom" && (
            <div className="flex items-center gap-1.5 bg-white px-3 py-1 rounded-full shadow-2xs">
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="text-xs outline-none"
              />
              <span className="text-xs text-slate-400">to</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="text-xs outline-none"
              />
            </div>
          )}
          <button
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#4C5CE5] text-white text-xs font-semibold hover:bg-[#3e4ed6] shadow-sm shadow-[#4C5CE5]/25 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      }
    >
      <div className="inline-flex flex-wrap gap-1.5 p-1.5 rounded-2xl bg-white shadow-2xs mb-6">
        {[
          { id: "calling", label: "Employee & Calling" },
          { id: "status", label: "Candidate Status" },
          { id: "files", label: "File Login & Disbursal" },
          { id: "attendance", label: "Attendance & Late" },
          { id: "transfers", label: "Lead Transfers" },
          { id: "swaps", label: "Swap Shift" },
          { id: "recordings", label: "Call Recordings" },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id as typeof tab)}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
              tab === t.id
                ? "bg-[#E8ECFD] text-[#4C5CE5]"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading || !data ? (
        <SurfaceCard className="p-10 text-center text-slate-400 text-xs">
          Generating reports...
        </SurfaceCard>
      ) : tab === "calling" ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {data.callingByStatus.map((c) => (
              <SurfaceCard key={c._id} className="p-4">
                <p className="text-xs font-semibold text-slate-500">{c._id}</p>
                <p className="text-2xl font-bold text-[#141b2d] mt-1 tabular-nums">
                  {c.count}
                </p>
                <p className="text-[11px] text-slate-400">
                  {Math.round(c.totalDurationSeconds / 60)} total mins
                </p>
              </SurfaceCard>
            ))}
          </div>
          <SurfaceCard className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-3.5 px-5">Employee</th>
                  <th className="py-3.5 px-4">Total Calls</th>
                  <th className="py-3.5 px-4">Received</th>
                  <th className="py-3.5 px-4">Not Received</th>
                  <th className="py-3.5 px-4">Interested</th>
                  <th className="py-3.5 px-4">Files</th>
                  <th className="py-3.5 px-5">Disbursed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.employeeCallingReport.map((r) => (
                  <tr key={r._id}>
                    <td className="py-3.5 px-5 font-semibold">{r.name}</td>
                    <td className="py-3.5 px-4">{r.totalCalls}</td>
                    <td className="py-3.5 px-4 text-[#1E8E3E] font-semibold">
                      {r.receivedCalls}
                    </td>
                    <td className="py-3.5 px-4 text-[#D93025] font-semibold">
                      {r.notReceivedCalls}
                    </td>
                    <td className="py-3.5 px-4 text-[#4C5CE5] font-semibold">
                      {r.interestedCalls}
                    </td>
                    <td className="py-3.5 px-4">{r.filesLoggedIn}</td>
                    <td className="py-3.5 px-5 font-semibold">
                      {r.disbursedFiles} ({formatCurrencyINR(r.disbursedAmount)})
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </SurfaceCard>
        </div>
      ) : tab === "status" ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {data.candidateStatusReport.map((s) => (
            <SurfaceCard key={s._id} className="p-5">
              <StatusBadge status={s._id} />
              <p className="text-3xl font-bold text-[#141b2d] mt-3 tabular-nums">
                {s.count}
              </p>
            </SurfaceCard>
          ))}
        </div>
      ) : tab === "files" ? (
        <SurfaceCard className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-3.5 px-5">Candidate</th>
                <th className="py-3.5 px-4">Employee</th>
                <th className="py-3.5 px-4">Bank / File</th>
                <th className="py-3.5 px-4">Login Amt</th>
                <th className="py-3.5 px-4">Disbursed</th>
                <th className="py-3.5 px-5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.fileLoginReport.map((f) => (
                <tr key={f._id}>
                  <td className="py-3.5 px-5 font-semibold">
                    {f.candidateId?.name}
                  </td>
                  <td className="py-3.5 px-4 text-xs">{f.employeeId?.name}</td>
                  <td className="py-3.5 px-4 text-xs">
                    {f.bankOrNbfcName} #{f.fileNumber}
                  </td>
                  <td className="py-3.5 px-4">
                    {formatCurrencyINR(f.loginAmount)}
                  </td>
                  <td className="py-3.5 px-4 font-semibold text-[#1E8E3E]">
                    {formatCurrencyINR(f.disbursedAmount)}
                  </td>
                  <td className="py-3.5 px-5">
                    <StatusBadge status={f.disbursementStatus} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </SurfaceCard>
      ) : tab === "attendance" ? (
        <SurfaceCard className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-3.5 px-5">Date</th>
                <th className="py-3.5 px-4">Employee</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4">Late By</th>
                <th className="py-3.5 px-5">Working Hours</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.attendanceReport.map((a) => (
                <tr key={a._id}>
                  <td className="py-3.5 px-5 font-mono text-xs">{a.dateKey}</td>
                  <td className="py-3.5 px-4 font-semibold">
                    {a.employeeId?.name}
                  </td>
                  <td className="py-3.5 px-4">
                    <StatusBadge status={a.status} />
                  </td>
                  <td className="py-3.5 px-4 text-xs">
                    {a.isLate ? `${a.lateByMinutes} mins` : "On Time"}
                  </td>
                  <td className="py-3.5 px-5 text-xs">
                    {Math.floor(a.workingMinutes / 60)}h {a.workingMinutes % 60}m
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </SurfaceCard>
      ) : tab === "transfers" ? (
        <SurfaceCard className="p-5 space-y-2">
          {data.transferReport.map((t) => (
            <div key={t._id} className="p-3.5 rounded-2xl bg-[#F8FAFE] text-xs">
              <strong>{t.candidateId?.name}</strong>:{" "}
              {t.fromEmployeeId?.name || "Unassigned"} →{" "}
              <strong className="text-[#4C5CE5]">{t.toEmployeeId?.name}</strong>{" "}
              ({t.reason}) • {formatDateTime(t.transferredAt)}
            </div>
          ))}
        </SurfaceCard>
      ) : tab === "swaps" ? (
        <SurfaceCard className="p-5 space-y-2">
          {data.swapReport.map((s) => (
            <div key={s._id} className="p-3.5 rounded-2xl bg-[#F8FAFE] text-xs">
              <strong>{s.employee1Id?.name}</strong> ({s.emp1ToEmp2Count}) ↔{" "}
              <strong>{s.employee2Id?.name}</strong> ({s.emp2ToEmp1Count}) •{" "}
              <StatusBadge status={s.status} /> • {formatDateTime(s.swappedAt)}
            </div>
          ))}
        </SurfaceCard>
      ) : (
        <SurfaceCard className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-3.5 px-5">Candidate</th>
                <th className="py-3.5 px-4">Employee</th>
                <th className="py-3.5 px-4">File Name</th>
                <th className="py-3.5 px-4">Duration</th>
                <th className="py-3.5 px-5">Recorded At</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data.recordingsReport || []).map((r) => (
                <tr key={r._id}>
                  <td className="py-3.5 px-5 font-semibold">
                    {r.candidateId?.name} ({r.candidateId?.phone})
                  </td>
                  <td className="py-3.5 px-4 text-xs">{r.employeeId?.name}</td>
                  <td className="py-3.5 px-4 text-xs">{r.originalFileName}</td>
                  <td className="py-3.5 px-4 text-xs">{r.durationSeconds}s</td>
                  <td className="py-3.5 px-5 text-xs">
                    {formatDateTime(r.recordedAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </SurfaceCard>
      )}
    </AppShell>
  );
}
