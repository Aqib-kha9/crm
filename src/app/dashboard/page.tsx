"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import {
  Users,
  PhoneCall,
  BadgeIndianRupee,
  UserCheck,
  ArrowUpRight,
  Calendar,
  TrendingUp,
  Briefcase,
  RefreshCw,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { AvatarInitials, EmptyState, SurfaceCard } from "@/components/UiPrimitives";
import { api, formatCurrencyINR, formatDateTime } from "@/lib/client-api";

interface DashboardResponse {
  role: "admin" | "employee";
  todayKey: string;
  summary: {
    totalCandidates: number;
    assignedCandidates: number;
    unassignedCandidates: number;
    totalEmployees: number;
    activeEmployees: number;
    totalCalls: number;
    callsReceived: number;
    callsNotReceived: number;
    callsInterested: number;
    callsCallBack: number;
    totalFilesLoggedIn: number;
    totalLoginAmount: number;
    totalDisbursements: number;
    totalDisbursedAmount: number;
    totalRecordings: number;
    totalTransfers: number;
  };
  attendanceOverview: {
    presentToday: number;
    lateToday: number;
    onTimeToday: number;
    absentOrPending: number;
    myTodayAttendance: {
      punchInTime?: string;
      status?: string;
    } | null;
    records: Array<{
      _id: string;
      employeeId?: { name: string; employeeCode: string };
      punchInTime: string;
      punchOutTime?: string;
      status: string;
      isLate: boolean;
      lateByMinutes: number;
    }>;
  };
  statusBreakdown: Array<{ _id: string; count: number }>;
  employeePerformance: Array<{
    _id: string;
    name: string;
    employeeCode: string;
    isActive: boolean;
    assignedLeads: number;
    totalCalls: number;
    receivedCalls: number;
    notReceivedCalls: number;
    filesLoggedIn: number;
    disbursements: number;
  }>;
  upcomingFollowUps: Array<{
    _id: string;
    name: string;
    phone: string;
    productType?: string;
    status: string;
    nextFollowUpAt: string;
    assignedTo?: { name: string };
  }>;
  recentTransfers: Array<{
    _id: string;
    candidateId?: { name: string; phone: string };
    fromEmployeeId?: { name: string } | null;
    toEmployeeId?: { name: string };
    reason: string;
    transferredAt: string;
  }>;
}

interface DailyTrendItem {
  _id: string;
  total: number;
  received: number;
  notReceived: number;
}

const DONUT_COLORS = ["#B7C3F8", "#A7DF9E", "#7DC5FA", "#F5D08E", "#E6EAF2"];

export default function DashboardPage() {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [trend, setTrend] = useState<DailyTrendItem[]>([]);
  const [chartPeriod, setChartPeriod] = useState<"daily" | "weekly" | "monthly">(
    "monthly"
  );
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [dash, rep] = await Promise.all([
        api.get<DashboardResponse>("/api/dashboard"),
        api.get<{ dailyTrend: DailyTrendItem[] }>(
          `/api/reports?period=${chartPeriod}`
        ),
      ]);
      setData(dash);
      setTrend(rep.dailyTrend || []);
    } finally {
      setLoading(false);
    }
  }, [chartPeriod]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const s = data?.summary;
  const totalCalls = s?.totalCalls ?? 0;
  const receivedCalls = s?.callsReceived ?? 0;
  const connectRate =
    totalCalls > 0 ? Math.round((receivedCalls / totalCalls) * 100) : 0;

  const activeEmployees = s?.activeEmployees ?? 0;
  const presentToday = data?.attendanceOverview.presentToday ?? 0;
  const attendancePct =
    data?.role === "admin"
      ? activeEmployees > 0
        ? Math.min(100, Math.round((presentToday / activeEmployees) * 100))
        : 0
      : data?.attendanceOverview.myTodayAttendance
        ? 100
        : 0;

  // Build 12 clean bar slots for the vertical pill chart
  const barSlots = Array.from({ length: 12 }, (_, idx) => {
    const item = trend[idx];
    return {
      label: item ? item._id.slice(5) : `D${idx + 1}`,
      total: item?.total ?? 0,
      received: item?.received ?? 0,
    };
  });
  const maxBar = Math.max(10, ...barSlots.map((b) => b.total));

  // Build top 5 status slices for segmented donut
  const statusTotal = Math.max(
    1,
    (data?.statusBreakdown || []).reduce((acc, x) => acc + x.count, 0)
  );
  const topStatuses = (data?.statusBreakdown || []).slice(0, 5);

  // Donut stroke math
  const r = 56;
  const circ = 2 * Math.PI * r;
  let offsetAcc = 0;

  return (
    <AppShell
      title="Dashboard"
      subtitle={data ? `Updated ${data.todayKey}` : "Loading..."}
      actions={
        <button
          onClick={loadAll}
          className="w-9 h-9 rounded-full bg-white shadow-[0_2px_10px_rgba(20,27,45,0.04)] flex items-center justify-center text-slate-600 hover:text-[#4C5CE5] transition cursor-pointer"
          title="Refresh"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
        </button>
      }
    >
      {/* Top 4 KPI Cards (Matches Screenshot 5) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-5">
        {/* Card 1: Total Candidates + Mini Vertical Bars */}
        <SurfaceCard className="p-5 flex flex-col justify-between min-h-[152px]">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-medium text-slate-600">
              Active Candidates
            </span>
            <span className="w-8 h-8 rounded-full bg-[#F3F6FC] flex items-center justify-center text-slate-600">
              <Users className="w-4 h-4" />
            </span>
          </div>
          <div className="flex items-end justify-between gap-2 my-2">
            <p className="text-3xl font-semibold text-[#141b2d] tabular-nums tracking-tight">
              {(s?.totalCandidates ?? 0).toLocaleString()}
            </p>
            <svg width="78" height="34" viewBox="0 0 78 34" className="shrink-0">
              {[18, 28, 22, 32, 24, 16].map((h, i) => (
                <g key={i}>
                  <rect
                    x={i * 13}
                    y={2}
                    width="7"
                    height="30"
                    rx="3.5"
                    fill="#EEF2F8"
                  />
                  <rect
                    x={i * 13}
                    y={32 - h}
                    width="7"
                    height={h}
                    rx="3.5"
                    fill={i === 3 ? "#4C5CE5" : "#A5DF9C"}
                  />
                </g>
              ))}
            </svg>
          </div>
          <p className="text-[11px] font-medium text-emerald-600 flex items-center gap-1">
            <TrendingUp className="w-3 h-3" />
            {s?.assignedCandidates ?? 0} assigned • {s?.unassignedCandidates ?? 0}{" "}
            pool
          </p>
        </SurfaceCard>

        {/* Card 2: Total Calls + Mini Sparkline */}
        <SurfaceCard className="p-5 flex flex-col justify-between min-h-[152px]">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-medium text-slate-600">
              Total Calls Logged
            </span>
            <span className="w-8 h-8 rounded-full bg-[#F3F6FC] flex items-center justify-center text-slate-600">
              <PhoneCall className="w-4 h-4" />
            </span>
          </div>
          <div className="flex items-end justify-between gap-2 my-2">
            <p className="text-3xl font-semibold text-[#141b2d] tabular-nums tracking-tight">
              +{totalCalls.toLocaleString()}
            </p>
            <svg width="82" height="36" viewBox="0 0 82 36" className="shrink-0">
              <path
                d="M2 28 C14 26, 20 14, 32 18 C44 22, 52 8, 62 12 C70 15, 75 6, 80 10"
                fill="none"
                stroke="#8D9CF2"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              <circle cx="62" cy="12" r="3.5" fill="#4C5CE5" />
            </svg>
          </div>
          <p className="text-[11px] font-medium text-slate-500">
            <span className="text-emerald-600 font-semibold">
              {connectRate}% connect
            </span>{" "}
            • {receivedCalls} received
          </p>
        </SurfaceCard>

        {/* Card 3: Disbursement Value + Ascending Bars */}
        <SurfaceCard className="p-5 flex flex-col justify-between min-h-[152px]">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-medium text-slate-600">
              Disbursed Volume
            </span>
            <span className="w-8 h-8 rounded-full bg-[#F3F6FC] flex items-center justify-center text-slate-600">
              <BadgeIndianRupee className="w-4 h-4" />
            </span>
          </div>
          <div className="flex items-end justify-between gap-2 my-2">
            <p className="text-2xl sm:text-3xl font-semibold text-[#141b2d] tabular-nums tracking-tight truncate">
              {formatCurrencyINR(s?.totalDisbursedAmount ?? 0)}
            </p>
            <svg width="78" height="34" viewBox="0 0 78 34" className="shrink-0">
              {[8, 12, 16, 21, 26, 30].map((h, i) => (
                <g key={i}>
                  <rect
                    x={i * 13}
                    y={2}
                    width="6"
                    height="30"
                    rx="3"
                    fill="#EEF2F8"
                  />
                  <rect
                    x={i * 13}
                    y={32 - h}
                    width="6"
                    height={h}
                    rx="3"
                    fill="#95DC8D"
                  />
                </g>
              ))}
            </svg>
          </div>
          <p className="text-[11px] font-medium text-emerald-600 flex items-center gap-1">
            <TrendingUp className="w-3 h-3" />
            {s?.totalFilesLoggedIn ?? 0} logged in • {s?.totalDisbursements ?? 0}{" "}
            disbursed
          </p>
        </SurfaceCard>

        {/* Card 4: Attendance Gauge Arc */}
        <SurfaceCard className="p-5 flex flex-col justify-between min-h-[152px]">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-medium text-slate-600">
              Today Attendance
            </span>
            <span className="w-8 h-8 rounded-full bg-[#F3F6FC] flex items-center justify-center text-slate-600">
              <UserCheck className="w-4 h-4" />
            </span>
          </div>
          <div className="flex items-end justify-between gap-2 my-1">
            <p className="text-3xl font-semibold text-[#141b2d] tabular-nums tracking-tight">
              {attendancePct}%
            </p>
            <svg width="84" height="46" viewBox="0 0 84 46" className="shrink-0">
              <path
                d="M10 42 A32 32 0 0 1 74 42"
                fill="none"
                stroke="#EAEFFE"
                strokeWidth="8"
                strokeLinecap="round"
              />
              <path
                d="M10 42 A32 32 0 0 1 74 42"
                fill="none"
                stroke="#A5B4FC"
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={`${(attendancePct / 100) * 100} 100`}
              />
              <circle cx="42" cy="36" r="10" fill="#F3F6FC" />
              <circle cx="42" cy="36" r="4" fill="#4C5CE5" />
            </svg>
          </div>
          <p className="text-[11px] font-medium text-slate-500">
            <span className="text-emerald-600 font-semibold">
              {data?.attendanceOverview.onTimeToday ?? 0} on-time
            </span>{" "}
            • {data?.attendanceOverview.lateToday ?? 0} late
          </p>
        </SurfaceCard>
      </div>

      {/* Middle Row: Bar Chart (8 cols) + Donut Distribution (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 mb-5">
        <SurfaceCard className="lg:col-span-8 p-6 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
            <div>
              <h2 className="text-base font-semibold text-[#141b2d]">
                Total Calling Activity
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Daily call volume & connect performance
              </p>
            </div>
            <div className="inline-flex p-1 rounded-full bg-[#F3F6FC]">
              {(["daily", "weekly", "monthly"] as const).map((p) => (
                <button
                  key={p}
                  onClick={() => setChartPeriod(p)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold capitalize transition cursor-pointer ${
                    chartPeriod === p
                      ? "bg-[#E6ECFD] text-[#4C5CE5]"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  {p === "daily" ? "Day" : p === "weekly" ? "Week" : "Month"}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-12 gap-2 sm:gap-3 items-end h-52 pt-4">
            {barSlots.map((slot, i) => {
              const pct =
                slot.total > 0
                  ? Math.max(12, Math.round((slot.total / maxBar) * 100))
                  : 8;
              return (
                <div
                  key={i}
                  className="flex flex-col items-center gap-2 h-full justify-end group"
                >
                  <div className="w-full max-w-[26px] h-40 rounded-full bg-[#F2F5FA] p-0.5 flex items-end overflow-hidden relative">
                    <div
                      className="w-full rounded-full bg-gradient-to-t from-[#9CE094] to-[#B7EAB0] group-hover:from-[#4C5CE5] group-hover:to-[#7684F2] transition-all duration-300"
                      style={{ height: `${pct}%` }}
                      title={`${slot.label}: ${slot.total} calls`}
                    />
                  </div>
                  <span className="text-[10px] font-medium text-slate-400 truncate max-w-full">
                    {slot.label}
                  </span>
                </div>
              );
            })}
          </div>
        </SurfaceCard>

        {/* Segmented Pastel Donut Chart */}
        <SurfaceCard className="lg:col-span-4 p-6 flex flex-col justify-between">
          <h2 className="text-base font-semibold text-[#141b2d]">
            Candidate Status Distribution
          </h2>

          <div className="my-5 flex items-center justify-center">
            <div className="relative w-40 h-40 flex items-center justify-center">
              <svg className="w-40 h-40 -rotate-90" viewBox="0 0 144 144">
                <circle
                  cx="72"
                  cy="72"
                  r={r}
                  fill="none"
                  stroke="#F1F4FA"
                  strokeWidth="18"
                />
                {topStatuses.map((st, idx) => {
                  const seg = Math.max(8, (st.count / statusTotal) * circ - 6);
                  const dashOffset = -offsetAcc;
                  offsetAcc += (st.count / statusTotal) * circ;
                  return (
                    <circle
                      key={st._id}
                      cx="72"
                      cy="72"
                      r={r}
                      fill="none"
                      stroke={DONUT_COLORS[idx % DONUT_COLORS.length]}
                      strokeWidth="18"
                      strokeDasharray={`${seg} ${circ}`}
                      strokeDashoffset={dashOffset}
                      strokeLinecap="round"
                    />
                  );
                })}
              </svg>
              <div className="w-11 h-11 rounded-full bg-[#F3F6FC] flex items-center justify-center text-[#4C5CE5] shadow-2xs">
                <Briefcase className="w-5 h-5" />
              </div>
            </div>
          </div>

          <div className="space-y-2">
            {topStatuses.length === 0 ? (
              <p className="text-xs text-slate-400 text-center">
                No candidate statuses yet
              </p>
            ) : (
              topStatuses.map((st, idx) => {
                const pct = Math.round((st.count / statusTotal) * 100);
                return (
                  <div
                    key={st._id}
                    className="flex items-center justify-between text-xs"
                  >
                    <span className="flex items-center gap-2 text-slate-600">
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{
                          backgroundColor:
                            DONUT_COLORS[idx % DONUT_COLORS.length],
                        }}
                      />
                      {st._id}
                    </span>
                    <span className="font-semibold text-[#141b2d] tabular-nums">
                      {pct}%
                    </span>
                  </div>
                );
              })
            )}
          </div>

          <div className="mt-4 p-3 rounded-2xl bg-[#F4F7FC] text-[11px] text-slate-600 flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-white flex items-center justify-center text-[#4C5CE5] shrink-0">
              <TrendingUp className="w-3.5 h-3.5" />
            </span>
            <span>
              {s?.totalRecordings ?? 0} call recordings &{" "}
              {s?.totalTransfers ?? 0} transfers synced
            </span>
          </div>
        </SurfaceCard>
      </div>

      {/* Bottom Row: Upcoming Follow-ups Carousel Cards */}
      <SurfaceCard className="p-6 mb-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold text-[#141b2d]">
            Upcoming Follow-up Calls
          </h2>
          <Link
            href="/calls"
            className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-[#F3F6FC] hover:bg-[#E8ECFD] text-xs font-semibold text-[#141b2d] transition"
          >
            View all
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {(data?.upcomingFollowUps || []).length === 0 ? (
          <EmptyState
            icon={Calendar}
            title="No upcoming follow-ups"
            description="Schedule follow-up calls from any candidate profile to see them here."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {data?.upcomingFollowUps.slice(0, 3).map((f) => (
              <Link
                key={f._id}
                href={`/candidates/${f._id}`}
                className="p-4 rounded-[20px] bg-[#F8FAFE] hover:bg-[#EEF2FF]/70 transition block"
              >
                <div className="flex items-center gap-3 mb-3">
                  <AvatarInitials name={f.name} size="md" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-[#141b2d] truncate">
                      {f.name}
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      {f.productType || "Follow-up call"}
                    </p>
                  </div>
                  <StatusBadge status={f.status} />
                </div>
                <div className="space-y-1 text-xs text-slate-500 pt-2 border-t border-slate-200/60">
                  <p className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-slate-400" />
                    {formatDateTime(f.nextFollowUpAt)}
                  </p>
                  <p className="flex items-center gap-1.5">
                    <UserCheck className="w-3.5 h-3.5 text-slate-400" />
                    {f.assignedTo?.name || "Assigned Agent"} • {f.phone}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        )}
      </SurfaceCard>

      {/* Admin Employee Leaderboard + Attendance & Transfer Overview */}
      {data?.role === "admin" && (
        <div className="space-y-5">
          {data.employeePerformance.length > 0 && (
            <SurfaceCard className="p-6 overflow-x-auto">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-semibold text-[#141b2d]">
                  Team Calling Performance
                </h2>
                <Link
                  href="/employees"
                  className="text-xs font-semibold text-[#4C5CE5] hover:underline"
                >
                  Manage Employees →
                </Link>
              </div>
              <table className="w-full text-sm text-left">
                <thead className="text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-100">
                  <tr>
                    <th className="py-2.5 pr-4">Employee</th>
                    <th className="py-2.5 px-3">Leads</th>
                    <th className="py-2.5 px-3">Calls</th>
                    <th className="py-2.5 px-3">Received</th>
                    <th className="py-2.5 px-3">Not Rec.</th>
                    <th className="py-2.5 px-3">Logins</th>
                    <th className="py-2.5 pl-3 text-right">Disbursed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.employeePerformance.map((emp) => (
                    <tr key={emp._id} className="hover:bg-[#F7F9FD]">
                      <td className="py-3 pr-4">
                        <div className="flex items-center gap-3">
                          <AvatarInitials name={emp.name} size="sm" />
                          <div>
                            <p className="text-xs font-semibold text-[#141b2d]">
                              {emp.name}
                            </p>
                            <p className="text-[11px] text-slate-400">
                              {emp.employeeCode}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-xs font-semibold tabular-nums">
                        {emp.assignedLeads}
                      </td>
                      <td className="py-3 px-3 text-xs font-semibold tabular-nums">
                        {emp.totalCalls}
                      </td>
                      <td className="py-3 px-3 text-xs font-semibold text-[#1E8E3E] tabular-nums">
                        {emp.receivedCalls}
                      </td>
                      <td className="py-3 px-3 text-xs font-semibold text-[#D93025] tabular-nums">
                        {emp.notReceivedCalls}
                      </td>
                      <td className="py-3 px-3 text-xs font-semibold tabular-nums">
                        {emp.filesLoggedIn}
                      </td>
                      <td className="py-3 pl-3 text-right">
                        <span className="px-2.5 py-1 rounded-full bg-[#EEF2FF] text-[#4C5CE5] text-xs font-semibold tabular-nums">
                          {emp.disbursements}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </SurfaceCard>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <SurfaceCard className="p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-base font-semibold text-[#141b2d]">
                    Today&apos;s Attendance Overview
                  </h2>
                  <p className="text-xs text-slate-400">
                    {data.attendanceOverview.presentToday} present •{" "}
                    {data.attendanceOverview.lateToday} late •{" "}
                    {data.attendanceOverview.absentOrPending} pending
                  </p>
                </div>
                <Link
                  href="/attendance"
                  className="text-xs font-semibold text-[#4C5CE5] hover:underline"
                >
                  Full Sheet →
                </Link>
              </div>
              {(data.attendanceOverview.records || []).length === 0 ? (
                <p className="text-xs text-slate-400 py-4">
                  No employees have punched in yet today.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {data.attendanceOverview.records.slice(0, 6).map((a) => (
                    <div
                      key={a._id}
                      className="flex items-center justify-between p-3 rounded-2xl bg-[#F8FAFE]"
                    >
                      <div className="flex items-center gap-3">
                        <AvatarInitials
                          name={a.employeeId?.name || "E"}
                          size="sm"
                        />
                        <div>
                          <p className="text-xs font-semibold text-[#141b2d]">
                            {a.employeeId?.name || "Employee"}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            In: {formatDateTime(a.punchInTime)}
                          </p>
                        </div>
                      </div>
                      <StatusBadge status={a.status} />
                    </div>
                  ))}
                </div>
              )}
            </SurfaceCard>

            <SurfaceCard className="p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-base font-semibold text-[#141b2d]">
                    Lead Allocation & Transfer Overview
                  </h2>
                  <p className="text-xs text-slate-400">
                    {s?.assignedCandidates ?? 0} assigned •{" "}
                    {s?.unassignedCandidates ?? 0} unassigned •{" "}
                    {s?.totalTransfers ?? 0} transfers
                  </p>
                </div>
                <Link
                  href="/transfers"
                  className="text-xs font-semibold text-[#4C5CE5] hover:underline"
                >
                  Transfer Console →
                </Link>
              </div>
              {data.recentTransfers.length === 0 ? (
                <p className="text-xs text-slate-400 py-4">
                  No lead transfers recorded yet.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {data.recentTransfers.slice(0, 5).map((t) => (
                    <div
                      key={t._id}
                      className="p-3 rounded-2xl bg-[#F8FAFE] text-xs"
                    >
                      <p className="font-semibold text-[#141b2d]">
                        {t.candidateId?.name || "Lead"}{" "}
                        <span className="text-slate-400 font-normal">
                          ({t.candidateId?.phone})
                        </span>
                      </p>
                      <p className="text-slate-600 mt-0.5">
                        {t.fromEmployeeId?.name || "Unassigned"} →{" "}
                        <strong className="text-[#4C5CE5]">
                          {t.toEmployeeId?.name}
                        </strong>{" "}
                        • {t.reason}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </SurfaceCard>
          </div>
        </div>
      )}
    </AppShell>
  );
}
