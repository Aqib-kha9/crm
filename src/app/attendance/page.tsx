"use client";

import React, { useEffect, useState, useCallback, useMemo } from "react";
import Link from "next/link";
import {
  MapPin,
  Clock,
  Edit3,
  Trash2,
  ShieldCheck,
  CalendarCheck2,
  CalendarDays,
  List,
  Search,
  Download,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Check,
  UserCheck,
  UserX,
  AlertCircle,
  Settings,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { Modal } from "@/components/Modal";
import { AvatarInitials, EmptyState, SurfaceCard } from "@/components/UiPrimitives";
import { api, exportToCsv, formatDateTime } from "@/lib/client-api";

interface AttendanceRow {
  _id: string;
  dateKey: string;
  employeeId?: {
    _id: string;
    name: string;
    employeeCode: string;
    shiftStart?: string;
    shiftEnd?: string;
  };
  punchInTime: string;
  punchOutTime?: string | null;
  workingMinutes: number;
  status: string;
  isLate: boolean;
  lateByMinutes: number;
  isEarlyDeparture: boolean;
  earlyByMinutes: number;
  geofenceRadiusApplied: number;
  punchInLocation: {
    distanceFromOfficeMeters: number;
    latitude: number;
    longitude: number;
  };
  punchOutLocation?: { distanceFromOfficeMeters: number } | null;
  notes?: string;
}

interface EmployeeOption {
  _id: string;
  name: string;
  employeeCode: string;
  shiftStart?: string;
  isActive: boolean;
}

interface AttendanceResponse {
  records: AttendanceRow[];
  todayKey: string;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  employees?: EmployeeOption[];
  stats?: {
    totalRecords: number;
    presentCount: number;
    lateCount: number;
    halfDayCount: number;
    absentCount: number;
    totalWorkingMinutes: number;
    avgWorkingMinutes: number;
    todaySummary: {
      totalActiveEmployees: number;
      punchedInTodayCount: number;
      onTimeTodayCount: number;
      lateTodayCount: number;
      missingTodayCount: number;
      missingEmployees: Array<{
        _id: string;
        name: string;
        employeeCode: string;
        shiftStart?: string;
      }>;
    };
  };
  geofenceConfig: {
    officeLocation: {
      name: string;
      latitude: number;
      longitude: number;
      address: string;
    };
    geofenceRadiusMeters: number;
    strictGeofence: boolean;
    lateThresholdMinutes: number;
    defaultShiftStart: string;
    defaultShiftEnd: string;
  } | null;
}

function formatMinutes(mins: number): string {
  const m = Math.max(0, Math.round(mins));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return `${h}h ${rem}m`;
}

function formatDateHeading(dateKey: string, todayKey?: string): string {
  const d = new Date(`${dateKey}T00:00:00Z`);
  const formatted = Number.isNaN(d.getTime())
    ? dateKey
    : d.toLocaleDateString("en-IN", {
        weekday: "short",
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      });
  if (todayKey && dateKey === todayKey) return `Today — ${formatted}`;
  return formatted;
}

function getVisiblePageNumbers(current: number, total: number): Array<number | "..."> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: Array<number | "..."> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);
  if (left > 2) pages.push("...");
  for (let p = left; p <= right; p++) pages.push(p);
  if (right < total - 1) pages.push("...");
  pages.push(total);
  return pages;
}

export default function AttendancePage() {
  const [data, setData] = useState<AttendanceResponse | null>(null);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters & Display Mode
  const [groupByDate, setGroupByDate] = useState(true);
  const [showMissingDrawer, setShowMissingDrawer] = useState(false);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[]>([]);

  const [datePreset, setDatePreset] = useState<
    "today" | "yesterday" | "last7days" | "thisMonth" | "all"
  >("thisMonth");
  const [monthFilter, setMonthFilter] = useState("");
  const [exactDate, setExactDate] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [sortBy, setSortBy] = useState("newest");

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [jumpPageInput, setJumpPageInput] = useState("");

  // Export CSV Modal State
  const [exportOpen, setExportOpen] = useState(false);
  const [exportPeriodMode, setExportPeriodMode] = useState<
    "month" | "range" | "current_filter"
  >("month");
  const [exportMonth, setExportMonth] = useState(
    new Date().toISOString().slice(0, 7)
  );
  const [exportFromDate, setExportFromDate] = useState("");
  const [exportToDate, setExportToDate] = useState("");
  const [exportFormat, setExportFormat] = useState<"detailed" | "summary">(
    "detailed"
  );
  const [exportEmpIds, setExportEmpIds] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");

  // Edit / Regularize Modal
  const [editing, setEditing] = useState<AttendanceRow | null>(null);
  const [editError, setEditError] = useState("");
  const [editForm, setEditForm] = useState({
    status: "Present",
    isLate: false,
    lateByMinutes: "0",
    workingMinutes: "0",
    notes: "",
  });

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const loadAttendance = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        limit: String(pageSize),
        sortBy,
        includeStats: "true",
      });
      if (statusFilter) qs.set("status", statusFilter);
      if (selectedEmployeeIds.length > 0) {
        qs.set("employeeIds", selectedEmployeeIds.join(","));
      }
      if (search) qs.set("search", search);

      if (exactDate) {
        qs.set("dateKey", exactDate);
      } else if (fromDate || toDate) {
        if (fromDate) qs.set("fromDate", fromDate);
        if (toDate) qs.set("toDate", toDate);
      } else if (monthFilter) {
        qs.set("monthKey", monthFilter);
      } else if (datePreset !== "all") {
        qs.set("datePreset", datePreset);
      }

      const res = await api.get<AttendanceResponse>(
        `/api/attendance?${qs.toString()}`
      );
      setData(res);
      if (res.employees?.length) setEmployees(res.employees);
    } finally {
      setLoading(false);
    }
  }, [
    page,
    pageSize,
    sortBy,
    statusFilter,
    selectedEmployeeIds,
    search,
    exactDate,
    fromDate,
    toDate,
    monthFilter,
    datePreset,
  ]);

  useEffect(() => {
    loadAttendance();
  }, [loadAttendance]);

  const records = useMemo(() => data?.records || [], [data?.records]);
  const pagination = data?.pagination || {
    page: 1,
    limit: pageSize,
    total: 0,
    totalPages: 1,
  };
  const cfg = data?.geofenceConfig;
  const stats = data?.stats;
  const todaySummary = stats?.todaySummary;

  const groupedByDate = useMemo(() => {
    const groups: Array<{
      dateKey: string;
      label: string;
      items: AttendanceRow[];
      presentCount: number;
      lateCount: number;
    }> = [];
    const map = new Map<string, number>();

    records.forEach((r) => {
      let idx = map.get(r.dateKey);
      if (idx === undefined) {
        idx = groups.length;
        map.set(r.dateKey, idx);
        groups.push({
          dateKey: r.dateKey,
          label: formatDateHeading(r.dateKey, data?.todayKey),
          items: [],
          presentCount: 0,
          lateCount: 0,
        });
      }
      groups[idx].items.push(r);
      if (r.isLate || r.status === "Late") {
        groups[idx].lateCount += 1;
      } else if (r.status === "Present") {
        groups[idx].presentCount += 1;
      }
    });
    return groups;
  }, [records, data?.todayKey]);

  const hasAnyFilter = Boolean(
    search ||
      statusFilter ||
      selectedEmployeeIds.length > 0 ||
      exactDate ||
      fromDate ||
      toDate ||
      monthFilter ||
      datePreset !== "thisMonth"
  );

  const resetAllFilters = () => {
    setSearchInput("");
    setSearch("");
    setStatusFilter("");
    setSelectedEmployeeIds([]);
    setExactDate("");
    setFromDate("");
    setToDate("");
    setMonthFilter("");
    setDatePreset("thisMonth");
    setSortBy("newest");
    setPage(1);
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setEditError("");
    try {
      await api.patch(`/api/attendance/${editing._id}`, {
        status: editForm.status,
        isLate: editForm.isLate,
        lateByMinutes: Number(editForm.lateByMinutes || 0),
        workingMinutes: Number(editForm.workingMinutes || 0),
        notes: editForm.notes,
      });
      setEditing(null);
      loadAttendance();
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : "Failed to update attendance"
      );
    }
  };

  const deleteAttendance = async (id: string) => {
    if (!confirm("Delete this attendance record?")) return;
    await api.delete(`/api/attendance/${id}`);
    loadAttendance();
  };

  const openExportModal = () => {
    setExportError("");
    if (fromDate || toDate) {
      setExportPeriodMode("range");
      setExportFromDate(fromDate);
      setExportToDate(toDate);
    } else if (monthFilter) {
      setExportPeriodMode("month");
      setExportMonth(monthFilter);
    } else {
      setExportPeriodMode("month");
      setExportMonth(new Date().toISOString().slice(0, 7));
    }
    setExportEmpIds(selectedEmployeeIds);
    setExportOpen(true);
  };

  const applyExportPresetDays = (days: number) => {
    const end = new Date();
    const start = new Date(Date.now() - (days - 1) * 86400000);
    const toKey = new Date(end.getTime() + 330 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const fromKey = new Date(start.getTime() + 330 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    setExportPeriodMode("range");
    setExportFromDate(fromKey);
    setExportToDate(toKey);
  };

  const runAttendanceCsvExport = async (e: React.FormEvent) => {
    e.preventDefault();
    setExportError("");

    const qs = new URLSearchParams({
      exportAll: "true",
      sortBy: "oldest",
    });

    let fileTag = "all";
    if (exportPeriodMode === "month") {
      if (!exportMonth) {
        setExportError("Please select a month to export.");
        return;
      }
      qs.set("monthKey", exportMonth);
      fileTag = exportMonth;
    } else if (exportPeriodMode === "range") {
      if (!exportFromDate && !exportToDate) {
        setExportError("Please select a From Date or To Date.");
        return;
      }
      if (exportFromDate) qs.set("fromDate", exportFromDate);
      if (exportToDate) qs.set("toDate", exportToDate);
      fileTag = `${exportFromDate || "start"}_to_${exportToDate || "end"}`;
    } else {
      if (statusFilter) qs.set("status", statusFilter);
      if (search) qs.set("search", search);
      if (exactDate) {
        qs.set("dateKey", exactDate);
        fileTag = exactDate;
      } else if (fromDate || toDate) {
        if (fromDate) qs.set("fromDate", fromDate);
        if (toDate) qs.set("toDate", toDate);
        fileTag = `${fromDate || "start"}_to_${toDate || "end"}`;
      } else if (monthFilter) {
        qs.set("monthKey", monthFilter);
        fileTag = monthFilter;
      } else if (datePreset !== "all") {
        qs.set("datePreset", datePreset);
        fileTag = datePreset;
      }
    }

    if (exportEmpIds.length > 0) {
      qs.set("employeeIds", exportEmpIds.join(","));
    }

    setExporting(true);
    try {
      const res = await api.get<{ records: AttendanceRow[] }>(
        `/api/attendance?${qs.toString()}`
      );
      const rows = res.records || [];
      if (rows.length === 0) {
        setExportError("No attendance records found for this month/duration.");
        return;
      }

      if (exportFormat === "summary") {
        const grouped = new Map<
          string,
          {
            name: string;
            code: string;
            totalDays: number;
            onTimePresent: number;
            lateDays: number;
            halfDays: number;
            absentDays: number;
            totalLateMins: number;
            totalWorkMins: number;
          }
        >();

        rows.forEach((r) => {
          const eid = r.employeeId?._id || "unknown";
          const cur = grouped.get(eid) || {
            name: r.employeeId?.name || "Employee",
            code: r.employeeId?.employeeCode || "",
            totalDays: 0,
            onTimePresent: 0,
            lateDays: 0,
            halfDays: 0,
            absentDays: 0,
            totalLateMins: 0,
            totalWorkMins: 0,
          };
          cur.totalDays += 1;
          if (r.status === "Half Day") cur.halfDays += 1;
          else if (r.status === "Absent") cur.absentDays += 1;
          else if (r.isLate || r.status === "Late") cur.lateDays += 1;
          else cur.onTimePresent += 1;
          cur.totalLateMins += r.lateByMinutes || 0;
          cur.totalWorkMins += r.workingMinutes || 0;
          grouped.set(eid, cur);
        });

        exportToCsv(
          `attendance_summary_${fileTag}.csv`,
          Array.from(grouped.values()).map((g) => ({
            Employee: g.name,
            EmployeeCode: g.code,
            Period: fileTag,
            DaysLogged: g.totalDays,
            OnTimePresent: g.onTimePresent,
            LateDays: g.lateDays,
            HalfDays: g.halfDays,
            AbsentDays: g.absentDays,
            TotalLateMinutes: g.totalLateMins,
            TotalWorkHours: formatMinutes(g.totalWorkMins),
            TotalHoursDecimal: (g.totalWorkMins / 60).toFixed(2),
          }))
        );
      } else {
        exportToCsv(
          `attendance_logs_${fileTag}.csv`,
          rows.map((r) => ({
            Date: r.dateKey,
            Employee: r.employeeId?.name || "",
            EmployeeCode: r.employeeId?.employeeCode || "",
            Shift: r.employeeId?.shiftStart
              ? `${r.employeeId.shiftStart}-${r.employeeId.shiftEnd || ""}`
              : "",
            PunchIn: formatDateTime(r.punchInTime),
            PunchOut: r.punchOutTime ? formatDateTime(r.punchOutTime) : "",
            WorkHours: formatMinutes(r.workingMinutes),
            WorkMinutes: r.workingMinutes || 0,
            DistanceMeters: r.punchInLocation.distanceFromOfficeMeters,
            GeofenceRadiusMeters: r.geofenceRadiusApplied,
            Late: r.isLate ? `Yes (${r.lateByMinutes}m)` : "No",
            LateMinutes: r.lateByMinutes || 0,
            Status: r.status,
            Notes: r.notes || "",
          }))
        );
      }
      setExportOpen(false);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : "Failed to export attendance"
      );
    } finally {
      setExporting(false);
    }
  };

  const handleJumpPage = (e: React.FormEvent) => {
    e.preventDefault();
    const target = Number(jumpPageInput);
    if (
      !Number.isFinite(target) ||
      target < 1 ||
      target > pagination.totalPages
    )
      return;
    setPage(Math.floor(target));
    setJumpPageInput("");
  };

  const startRow =
    pagination.total === 0 ? 0 : (pagination.page - 1) * pageSize + 1;
  const endRow = Math.min(pagination.total, pagination.page * pageSize);

  const renderRow = (r: AttendanceRow) => {
    const withinFence =
      r.punchInLocation.distanceFromOfficeMeters <= r.geofenceRadiusApplied;

    return (
      <tr key={r._id} className="hover:bg-indigo-50/30 transition">
        <td className="py-3.5 px-5 font-mono text-xs font-bold text-slate-800">
          {r.dateKey}
        </td>
        <td className="py-3.5 px-4">
          <div className="flex items-center gap-2.5">
            <AvatarInitials name={r.employeeId?.name || "E"} size="sm" />
            <div>
              <p className="font-bold text-xs text-slate-900">
                {r.employeeId?.name || "Employee"}
              </p>
              <p className="text-[11px] text-slate-400">
                {r.employeeId?.employeeCode}
                {r.employeeId?.shiftStart
                  ? ` • Shift ${r.employeeId.shiftStart}`
                  : ""}
              </p>
            </div>
          </div>
        </td>
        <td className="py-3.5 px-4 text-xs">
          <p className="font-medium text-slate-800">
            {formatDateTime(r.punchInTime)}
          </p>
          {r.isLate && (
            <p className="text-amber-600 font-bold text-[11px]">
              Late by {r.lateByMinutes}m
            </p>
          )}
        </td>
        <td className="py-3.5 px-4 text-xs">
          {r.punchOutTime ? (
            <>
              <p className="text-slate-800">{formatDateTime(r.punchOutTime)}</p>
              {r.isEarlyDeparture && (
                <p className="text-rose-600 font-semibold text-[11px]">
                  Early by {r.earlyByMinutes}m
                </p>
              )}
            </>
          ) : (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-indigo-50 text-[#4C5CE5] text-[11px] font-semibold">
              Active / Pending Out
            </span>
          )}
        </td>
        <td className="py-3.5 px-4 text-xs font-bold tabular-nums text-slate-800">
          {formatMinutes(r.workingMinutes)}
        </td>
        <td className="py-3.5 px-4 text-xs tabular-nums">
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-semibold ${
              withinFence
                ? "bg-emerald-50 text-emerald-700"
                : "bg-rose-50 text-rose-700"
            }`}
          >
            <MapPin className="w-3 h-3" />
            {r.punchInLocation.distanceFromOfficeMeters}m /{" "}
            {r.geofenceRadiusApplied}m
          </span>
        </td>
        <td className="py-3.5 px-4">
          <StatusBadge status={r.status} />
          {r.notes && (
            <p className="text-[11px] text-slate-400 mt-0.5 max-w-[160px] truncate">
              {r.notes}
            </p>
          )}
        </td>
        <td className="py-3.5 px-5">
          <div className="flex justify-end gap-1.5">
            <button
              onClick={() => {
                setEditing(r);
                setEditError("");
                setEditForm({
                  status: r.status,
                  isLate: r.isLate,
                  lateByMinutes: String(r.lateByMinutes || 0),
                  workingMinutes: String(r.workingMinutes || 0),
                  notes: r.notes || "",
                });
              }}
              title="Regularize Attendance"
              className="p-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => deleteAttendance(r._id)}
              title="Delete Record"
              className="p-2 rounded-xl bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </td>
      </tr>
    );
  };

  return (
    <AppShell
      title="Attendance & Geofencing Monitor"
      subtitle={`${cfg?.officeLocation.name || "Office HQ"} • Radius: ${
        cfg?.geofenceRadiusMeters ?? 20
      }m • Shift: ${cfg?.defaultShiftStart || "09:30"}–${
        cfg?.defaultShiftEnd || "18:30"
      } (Late > ${cfg?.lateThresholdMinutes ?? 10}m) • Mobile GPS Punch Only`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/settings"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold shadow-2xs transition"
          >
            <Settings className="w-3.5 h-3.5" />
            Geofence Rules
          </Link>
          <button
            type="button"
            onClick={openExportModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#4C5CE5] hover:bg-[#3e4ed6] text-white text-xs font-semibold shadow-sm cursor-pointer transition"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      }
    >
      {/* Top Admin Summary Strip (Replaces Employee Punch-In Card) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <button
          type="button"
          onClick={() => {
            setExactDate("");
            setFromDate("");
            setToDate("");
            setMonthFilter("");
            setDatePreset("today");
            setPage(1);
          }}
          className={`text-left p-4 rounded-[22px] bg-white border transition cursor-pointer shadow-[0_2px_12px_rgba(20,27,45,0.03)] ${
            datePreset === "today" && !exactDate && !monthFilter
              ? "border-[#4C5CE5] ring-2 ring-[#4C5CE5]/15"
              : "border-transparent hover:border-slate-200"
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Today Punched In</span>
            <UserCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold text-[#141b2d] mt-1.5 tabular-nums">
            {todaySummary?.punchedInTodayCount ?? 0}{" "}
            <span className="text-sm font-semibold text-slate-400">
              / {todaySummary?.totalActiveEmployees ?? 0}
            </span>
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            On time: <strong className="text-emerald-600">{todaySummary?.onTimeTodayCount ?? 0}</strong> • Late:{" "}
            <strong className="text-amber-600">{todaySummary?.lateTodayCount ?? 0}</strong>
          </p>
        </button>

        <button
          type="button"
          onClick={() => setShowMissingDrawer((v) => !v)}
          className={`text-left p-4 rounded-[22px] bg-white border transition cursor-pointer shadow-[0_2px_12px_rgba(20,27,45,0.03)] ${
            showMissingDrawer
              ? "border-rose-400 ring-2 ring-rose-400/20"
              : "border-transparent hover:border-slate-200"
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Not Punched In Today</span>
            <UserX className="w-4 h-4 text-rose-600" />
          </div>
          <p className="text-2xl font-bold text-rose-600 mt-1.5 tabular-nums">
            {todaySummary?.missingTodayCount ?? 0}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {showMissingDrawer ? "Hide missing staff" : "Click to see missing staff"}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setStatusFilter(statusFilter === "Late" ? "" : "Late");
            setPage(1);
          }}
          className={`text-left p-4 rounded-[22px] bg-white border transition cursor-pointer shadow-[0_2px_12px_rgba(20,27,45,0.03)] ${
            statusFilter === "Late"
              ? "border-amber-400 ring-2 ring-amber-400/20"
              : "border-transparent hover:border-slate-200"
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Late Arrivals (Filter)</span>
            <AlertCircle className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-bold text-amber-600 mt-1.5 tabular-nums">
            {stats?.lateCount ?? 0}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Present: <strong>{stats?.presentCount ?? 0}</strong> • Half Day:{" "}
            <strong>{stats?.halfDayCount ?? 0}</strong>
          </p>
        </button>

        <div className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)]">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Geofence & Avg Hours</span>
            <ShieldCheck className="w-4 h-4 text-[#4C5CE5]" />
          </div>
          <p className="text-2xl font-bold text-[#141b2d] mt-1.5 tabular-nums">
            {formatMinutes(stats?.avgWorkingMinutes ?? 0)}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1">
            <Clock className="w-3 h-3" />
            Total logged: {formatMinutes(stats?.totalWorkingMinutes ?? 0)}
          </p>
        </div>
      </div>

      {/* Expandable Missing Today Staff Drawer */}
      {showMissingDrawer && (
        <SurfaceCard className="p-4 mb-4 border border-rose-200/80 bg-rose-50/40">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-bold text-rose-900">
              Active Staff Yet to Punch In Today ({data?.todayKey})
            </p>
            <button
              type="button"
              onClick={() => setShowMissingDrawer(false)}
              className="text-xs font-semibold text-rose-700 hover:underline cursor-pointer"
            >
              Close
            </button>
          </div>
          {!todaySummary?.missingEmployees.length ? (
            <p className="text-xs text-emerald-700 font-semibold">
              All active employees have punched in today!
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {todaySummary.missingEmployees.map((emp) => (
                <span
                  key={emp._id}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-rose-200 text-xs font-semibold text-slate-800"
                >
                  {emp.name}
                  <span className="text-[10px] text-rose-600 font-mono">
                    {emp.employeeCode} • {emp.shiftStart || "09:30"}
                  </span>
                </span>
              ))}
            </div>
          )}
        </SurfaceCard>
      )}

      {/* Header Row: Date-Wise Toggle + Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="inline-flex p-1 rounded-full bg-white shadow-2xs">
          <button
            type="button"
            onClick={() => setGroupByDate(true)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition ${
              groupByDate
                ? "bg-[#4C5CE5] text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <CalendarDays className="w-3.5 h-3.5" />
            Date-Wise Sheet
          </button>
          <button
            type="button"
            onClick={() => setGroupByDate(false)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition ${
              !groupByDate
                ? "bg-[#4C5CE5] text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <List className="w-3.5 h-3.5" />
            Table View
          </button>
        </div>

        <span className="text-xs text-slate-500 font-semibold">
          {pagination.total.toLocaleString()} attendance records
        </span>
      </div>

      <SurfaceCard className="p-4 mb-5 space-y-3">
        {/* Quick Date Presets */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mr-1">
              Quick Period:
            </span>
            {[
              { key: "today", label: "Today" },
              { key: "yesterday", label: "Yesterday" },
              { key: "last7days", label: "Last 7 Days" },
              { key: "thisMonth", label: "This Month" },
              { key: "all", label: "All Records" },
            ].map((p) => {
              const active =
                !exactDate &&
                !fromDate &&
                !toDate &&
                !monthFilter &&
                datePreset === p.key;
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => {
                    setExactDate("");
                    setFromDate("");
                    setToDate("");
                    setMonthFilter("");
                    setDatePreset(p.key as typeof datePreset);
                    setPage(1);
                  }}
                  className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer transition ${
                    active
                      ? "bg-[#4C5CE5] text-white"
                      : "bg-slate-100 text-slate-700 hover:bg-[#EEF2FF]"
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-400 font-semibold">Rows:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="px-2.5 py-1 rounded-xl border border-slate-200 bg-white text-xs font-semibold"
            >
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
              <option value={250}>250</option>
            </select>
          </div>
        </div>

        {/* Search, Status, Month, Exact Date, Sort */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search employee or code..."
              className="w-full pl-10 pr-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 transition"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-slate-50/50 focus:bg-white"
          >
            <option value="">All Statuses</option>
            {["Present", "Late", "Half Day", "Absent"].map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <input
            type="month"
            title="Filter by Month"
            value={monthFilter}
            onChange={(e) => {
              setMonthFilter(e.target.value);
              setExactDate("");
              setFromDate("");
              setToDate("");
              setPage(1);
            }}
            className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-slate-50/50 focus:bg-white"
          />

          <input
            type="date"
            title="Filter by Exact Date"
            value={exactDate}
            onChange={(e) => {
              setExactDate(e.target.value);
              setMonthFilter("");
              setFromDate("");
              setToDate("");
              setPage(1);
            }}
            className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-slate-50/50 focus:bg-white"
          />

          <select
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-slate-50/50 focus:bg-white"
          >
            <option value="newest">Sort: Newest Date</option>
            <option value="oldest">Sort: Oldest Date</option>
            <option value="late">Sort: Highest Late Mins</option>
            <option value="hours">Sort: Longest Work Hours</option>
          </select>
        </div>

        {/* Custom Range + Reset + Multi-Employee Picker */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-500 font-semibold">Custom Range:</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setExactDate("");
                setMonthFilter("");
                setPage(1);
              }}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50/50 text-xs"
            />
            <span className="text-slate-400">to</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setExactDate("");
                setMonthFilter("");
                setPage(1);
              }}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50/50 text-xs"
            />
          </div>

          {hasAnyFilter && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Reset Filters
            </button>
          )}
        </div>

        {employees.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mr-1">
              Employees:
            </span>
            <button
              type="button"
              onClick={() => {
                setSelectedEmployeeIds([]);
                setPage(1);
              }}
              className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer transition ${
                selectedEmployeeIds.length === 0
                  ? "bg-[#4C5CE5] text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-[#EEF2FF]"
              }`}
            >
              All ({employees.length})
            </button>
            {employees.map((emp) => {
              const selected = selectedEmployeeIds.includes(emp._id);
              return (
                <button
                  key={emp._id}
                  type="button"
                  onClick={() => {
                    setSelectedEmployeeIds((prev) =>
                      prev.includes(emp._id)
                        ? prev.filter((id) => id !== emp._id)
                        : [...prev, emp._id]
                    );
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold cursor-pointer transition ${
                    selected
                      ? "bg-[#4C5CE5] text-white"
                      : "bg-slate-100 text-slate-700 hover:bg-[#EEF2FF]"
                  }`}
                >
                  {selected && <Check className="w-3 h-3" />}
                  {emp.name}
                </button>
              );
            })}
          </div>
        )}
      </SurfaceCard>

      {/* Main Attendance Content */}
      <SurfaceCard className="overflow-hidden">
        {loading ? (
          <div className="py-12 text-center text-slate-400 text-xs">
            Loading attendance logs...
          </div>
        ) : records.length === 0 ? (
          <EmptyState
            icon={CalendarCheck2}
            title="No attendance logs found"
            description={
              hasAnyFilter
                ? "Try clearing your active date, status, or employee filters."
                : "Records will appear here once employees punch in via the mobile app."
            }
            action={
              hasAnyFilter ? (
                <button
                  onClick={resetAllFilters}
                  className="px-4 py-2 rounded-full bg-[#4C5CE5] text-white text-xs font-bold cursor-pointer"
                >
                  Reset Filters
                </button>
              ) : undefined
            }
          />
        ) : groupByDate ? (
          <div className="divide-y divide-slate-200">
            {groupedByDate.map((group) => (
              <div key={group.dateKey}>
                <div className="px-5 py-2.5 bg-[#F4F7FD] border-b border-slate-200/70 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CalendarDays className="w-4 h-4 text-[#4C5CE5]" />
                    <span className="text-xs font-bold text-[#141b2d]">
                      {group.label}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                    <span className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700">
                      {group.items.length} logs
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700">
                      {group.presentCount} on time
                    </span>
                    {group.lateCount > 0 && (
                      <span className="px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-700">
                        {group.lateCount} late
                      </span>
                    )}
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50/70 text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-100">
                      <tr>
                        <th className="py-2.5 px-5">Date</th>
                        <th className="py-2.5 px-4">Employee</th>
                        <th className="py-2.5 px-4">Punch In</th>
                        <th className="py-2.5 px-4">Punch Out</th>
                        <th className="py-2.5 px-4">Work Hours</th>
                        <th className="py-2.5 px-4">Geofence Distance</th>
                        <th className="py-2.5 px-4">Status</th>
                        <th className="py-2.5 px-5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {group.items.map(renderRow)}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50/90 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200/80">
                <tr>
                  <th className="py-3.5 px-5">Date</th>
                  <th className="py-3.5 px-4">Employee</th>
                  <th className="py-3.5 px-4">Punch In</th>
                  <th className="py-3.5 px-4">Punch Out</th>
                  <th className="py-3.5 px-4">Work Hours</th>
                  <th className="py-3.5 px-4">Geofence Distance</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {records.map(renderRow)}
              </tbody>
            </table>
          </div>
        )}

        {/* Production Pagination Bar */}
        <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/40 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
          <span>
            Showing{" "}
            <strong>
              {startRow.toLocaleString()}–{endRow.toLocaleString()}
            </strong>{" "}
            of <strong>{pagination.total.toLocaleString()}</strong> records (Page{" "}
            <strong>{pagination.page.toLocaleString()}</strong> of{" "}
            <strong>{pagination.totalPages.toLocaleString()}</strong>)
          </span>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              <button
                disabled={pagination.page <= 1}
                onClick={() => setPage(1)}
                title="First Page"
                className="p-1.5 rounded-xl border border-slate-200 bg-white disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
              >
                <ChevronsLeft className="w-4 h-4" />
              </button>
              <button
                disabled={pagination.page <= 1}
                onClick={() => setPage((p) => p - 1)}
                title="Previous Page"
                className="p-1.5 rounded-xl border border-slate-200 bg-white disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              {getVisiblePageNumbers(pagination.page, pagination.totalPages).map(
                (item, idx) =>
                  item === "..." ? (
                    <span key={`dots-${idx}`} className="px-1.5 text-slate-400">
                      ...
                    </span>
                  ) : (
                    <button
                      key={item}
                      onClick={() => setPage(item)}
                      className={`min-w-8 h-8 px-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                        pagination.page === item
                          ? "bg-[#4C5CE5] text-white shadow-xs"
                          : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      {item}
                    </button>
                  )
              )}

              <button
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
                title="Next Page"
                className="p-1.5 rounded-xl border border-slate-200 bg-white disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => setPage(pagination.totalPages)}
                title="Last Page"
                className="p-1.5 rounded-xl border border-slate-200 bg-white disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
              >
                <ChevronsRight className="w-4 h-4" />
              </button>
            </div>

            {pagination.totalPages > 5 && (
              <form onSubmit={handleJumpPage} className="flex items-center gap-1">
                <input
                  type="number"
                  min={1}
                  max={pagination.totalPages}
                  value={jumpPageInput}
                  onChange={(e) => setJumpPageInput(e.target.value)}
                  placeholder="Page #"
                  className="w-16 px-2 py-1 rounded-xl border border-slate-200 bg-white text-xs text-center"
                />
                <button
                  type="submit"
                  className="px-2.5 py-1 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 font-semibold text-xs cursor-pointer"
                >
                  Go
                </button>
              </form>
            )}
          </div>
        </div>
      </SurfaceCard>

      {/* Regularize Attendance Modal */}
      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={`Regularize Attendance — ${editing?.employeeId?.name || ""}`}
        subtitle={editing?.dateKey}
      >
        {editError && (
          <div className="mb-3 p-3 rounded-xl bg-[#FDECEC] text-[#D93025] text-xs font-semibold">
            {editError}
          </div>
        )}
        <form onSubmit={saveEdit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Status
              </label>
              <select
                value={editForm.status}
                onChange={(e) =>
                  setEditForm({ ...editForm, status: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
              >
                {["Present", "Late", "Half Day", "Absent"].map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Work Minutes
              </label>
              <input
                type="number"
                min={0}
                value={editForm.workingMinutes}
                onChange={(e) =>
                  setEditForm({ ...editForm, workingMinutes: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 items-center">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={editForm.isLate}
                onChange={(e) =>
                  setEditForm({ ...editForm, isLate: e.target.checked })
                }
              />
              Mark as Late Arrival
            </label>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Late Minutes
              </label>
              <input
                type="number"
                min={0}
                value={editForm.lateByMinutes}
                onChange={(e) =>
                  setEditForm({ ...editForm, lateByMinutes: e.target.value })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Regularization Note
            </label>
            <textarea
              rows={2}
              value={editForm.notes}
              onChange={(e) =>
                setEditForm({ ...editForm, notes: e.target.value })
              }
              placeholder="Admin regularization note..."
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="px-4 py-2 rounded-full border border-slate-200 text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-full bg-[#4C5CE5] text-white text-xs font-bold cursor-pointer"
            >
              Save Changes
            </button>
          </div>
        </form>
      </Modal>

      {/* Month / Custom Duration CSV Export Modal */}
      <Modal
        open={exportOpen}
        onClose={() => !exporting && setExportOpen(false)}
        title="Export Attendance Report (CSV)"
        subtitle="Download complete month-wise or custom duration attendance sheets & payroll summaries"
        maxWidthClass="max-w-xl"
      >
        {exportError && (
          <div className="mb-3 p-3 rounded-xl bg-[#FDECEC] text-[#D93025] text-xs font-semibold">
            {exportError}
          </div>
        )}
        <form onSubmit={runAttendanceCsvExport} className="space-y-4">
          <div className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
              1. Choose Export Period
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { key: "month", label: "Month-Wise" },
                { key: "range", label: "Custom Duration" },
                { key: "current_filter", label: "Current Filters" },
              ].map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() =>
                    setExportPeriodMode(m.key as typeof exportPeriodMode)
                  }
                  className={`py-2 px-3 rounded-xl border text-xs font-bold cursor-pointer transition ${
                    exportPeriodMode === m.key
                      ? "bg-[#4C5CE5] border-[#4C5CE5] text-white"
                      : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {exportPeriodMode === "month" && (
              <div className="pt-1">
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Select Month
                </label>
                <input
                  type="month"
                  value={exportMonth}
                  onChange={(e) => setExportMonth(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
                />
              </div>
            )}

            {exportPeriodMode === "range" && (
              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { days: 7, label: "Last 7 Days" },
                    { days: 15, label: "Last 15 Days" },
                    { days: 30, label: "Last 30 Days" },
                  ].map((p) => (
                    <button
                      key={p.days}
                      type="button"
                      onClick={() => applyExportPresetDays(p.days)}
                      className="px-2.5 py-1 rounded-full bg-[#EEF2FF] text-[#4C5CE5] text-[11px] font-bold hover:bg-indigo-100 cursor-pointer"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      From Date
                    </label>
                    <input
                      type="date"
                      value={exportFromDate}
                      onChange={(e) => setExportFromDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      To Date
                    </label>
                    <input
                      type="date"
                      value={exportToDate}
                      onChange={(e) => setExportToDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
              2. CSV Format
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setExportFormat("detailed")}
                className={`p-3 rounded-xl border text-left text-xs cursor-pointer transition ${
                  exportFormat === "detailed"
                    ? "bg-[#EEF2FF] border-[#4C5CE5] text-[#141b2d] font-bold"
                    : "bg-white border-slate-200 text-slate-600"
                }`}
              >
                <p className="font-bold">Detailed Daily Logs</p>
                <p className="text-[11px] text-slate-500 font-normal mt-0.5">
                  Every punch-in, punch-out, GPS distance & hours
                </p>
              </button>
              <button
                type="button"
                onClick={() => setExportFormat("summary")}
                className={`p-3 rounded-xl border text-left text-xs cursor-pointer transition ${
                  exportFormat === "summary"
                    ? "bg-[#EEF2FF] border-[#4C5CE5] text-[#141b2d] font-bold"
                    : "bg-white border-slate-200 text-slate-600"
                }`}
              >
                <p className="font-bold">Employee Payroll Summary</p>
                <p className="text-[11px] text-slate-500 font-normal mt-0.5">
                  Totals per employee: Present, Late, Work Hours
                </p>
              </button>
            </div>
          </div>

          {employees.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  3. Employees (Blank = All)
                </label>
                {exportEmpIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setExportEmpIds([])}
                    className="text-xs font-semibold text-[#4C5CE5] hover:underline cursor-pointer"
                  >
                    Select All Employees
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 rounded-xl bg-slate-50 border border-slate-200">
                {employees.map((emp) => {
                  const selected = exportEmpIds.includes(emp._id);
                  return (
                    <button
                      key={emp._id}
                      type="button"
                      onClick={() =>
                        setExportEmpIds((prev) =>
                          prev.includes(emp._id)
                            ? prev.filter((id) => id !== emp._id)
                            : [...prev, emp._id]
                        )
                      }
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer transition ${
                        selected
                          ? "bg-[#4C5CE5] text-white"
                          : "bg-white border border-slate-200 text-slate-700"
                      }`}
                    >
                      {selected && <Check className="w-3 h-3" />}
                      {emp.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={exporting}
              onClick={() => setExportOpen(false)}
              className="px-4 py-2 rounded-full border border-slate-200 text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={exporting}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[#4C5CE5] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              {exporting ? "Preparing CSV..." : "Download CSV"}
            </button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
