"use client";

import React, { useEffect, useState, useCallback, useMemo } from "react";
import Link from "next/link";
import {
  Upload,
  Download,
  Trash2,
  Mic,
  Headphones,
  Search,
  CalendarDays,
  List,
  Clock,
  HardDrive,
  Calendar,
  Check,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ShieldCheck,
  FileAudio,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Modal } from "@/components/Modal";
import { AvatarInitials, EmptyState, SurfaceCard } from "@/components/UiPrimitives";
import { useAuth } from "@/components/AuthProvider";
import {
  api,
  exportToCsv,
  formatDateTime,
  uploadAudioToCloudinary,
} from "@/lib/client-api";

interface RecordingRow {
  _id: string;
  candidateId?: { _id: string; name: string; phone: string; city?: string };
  employeeId?: { _id: string; name: string; employeeCode: string };
  audioUrl: string;
  originalFileName: string;
  durationSeconds: number;
  fileSizeBytes: number;
  recordedAt: string;
  remarks?: string;
}

interface CandidateLite {
  _id: string;
  name: string;
  phone: string;
  city?: string;
}

interface EmployeeOption {
  _id: string;
  name: string;
  employeeCode: string;
  isActive: boolean;
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${rem}s`;
  return `${rem}s`;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 KB";
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

function getIstDateKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Unknown";
  return new Date(d.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
}

function formatDateHeading(dateKey: string): string {
  const now = new Date();
  const todayKey = new Date(now.getTime() + 330 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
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
  if (dateKey === todayKey) return `Today — ${formatted}`;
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

export default function RecordingsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";

  const [recordings, setRecordings] = useState<RecordingRow[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [employeeAccessAllowed, setEmployeeAccessAllowed] = useState(true);

  const [stats, setStats] = useState({
    totalRecordings: 0,
    totalDurationSeconds: 0,
    totalFileSizeBytes: 0,
    todayRecordingsCount: 0,
  });

  // View & Filter State
  const [groupByDate, setGroupByDate] = useState(true);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[]>([]);
  const [datePreset, setDatePreset] = useState<
    "" | "today" | "yesterday" | "last7days" | "thisMonth"
  >("");
  const [exactDate, setExactDate] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [sortBy, setSortBy] = useState("newest");

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [jumpPageInput, setJumpPageInput] = useState("");
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  // Upload Modal State
  const [uploadOpen, setUploadOpen] = useState(false);
  const [candSearchInput, setCandSearchInput] = useState("");
  const [candidates, setCandidates] = useState<CandidateLite[]>([]);
  const [searchingCands, setSearchingCands] = useState(false);
  const [selectedCandidateId, setSelectedCandidateId] = useState("");
  const [uploadEmployeeId, setUploadEmployeeId] = useState("");
  const [remarks, setRemarks] = useState("");
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    if (!uploadOpen) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      setSearchingCands(true);
      try {
        const qs = new URLSearchParams({ limit: "25" });
        if (candSearchInput.trim()) qs.set("search", candSearchInput.trim());
        const res = await api.get<{ candidates: CandidateLite[] }>(
          `/api/candidates?${qs.toString()}`
        );
        if (!cancelled) setCandidates(res.candidates);
      } finally {
        if (!cancelled) setSearchingCands(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [uploadOpen, candSearchInput]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams({
        page: String(page),
        limit: String(pageSize),
        sortBy,
        includeStats: "true",
      });
      if (selectedEmployeeIds.length > 0) {
        qs.set("employeeIds", selectedEmployeeIds.join(","));
      }
      if (search) qs.set("search", search);
      if (exactDate) {
        qs.set("dateKey", exactDate);
      } else if (fromDate || toDate) {
        if (fromDate) qs.set("fromDate", fromDate);
        if (toDate) qs.set("toDate", toDate);
      } else if (datePreset) {
        qs.set("datePreset", datePreset);
      }

      const res = await api.get<{
        recordings: RecordingRow[];
        pagination: { total: number; totalPages: number };
        employees?: EmployeeOption[];
        stats?: typeof stats;
        allowEmployeeRecordingAccess?: boolean;
      }>(`/api/recordings?${qs.toString()}`);

      setRecordings(res.recordings);
      setTotalPages(res.pagination.totalPages);
      setTotalCount(res.pagination.total);
      if (res.employees?.length) setEmployees(res.employees);
      if (res.stats) setStats(res.stats);
      if (res.allowEmployeeRecordingAccess !== undefined) {
        setEmployeeAccessAllowed(res.allowEmployeeRecordingAccess);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load recordings");
    } finally {
      setLoading(false);
    }
  }, [
    page,
    pageSize,
    sortBy,
    selectedEmployeeIds,
    search,
    exactDate,
    fromDate,
    toDate,
    datePreset,
  ]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const hasAnyFilter = Boolean(
    search ||
      selectedEmployeeIds.length > 0 ||
      datePreset ||
      exactDate ||
      fromDate ||
      toDate
  );

  const resetAllFilters = () => {
    setSearchInput("");
    setSearch("");
    setSelectedEmployeeIds([]);
    setDatePreset("");
    setExactDate("");
    setFromDate("");
    setToDate("");
    setSortBy("newest");
    setPage(1);
  };

  const groupedByDate = useMemo(() => {
    const groups: Array<{
      dateKey: string;
      label: string;
      items: RecordingRow[];
      totalSeconds: number;
    }> = [];
    const map = new Map<string, number>();

    recordings.forEach((r) => {
      const dk = getIstDateKey(r.recordedAt);
      let idx = map.get(dk);
      if (idx === undefined) {
        idx = groups.length;
        map.set(dk, idx);
        groups.push({
          dateKey: dk,
          label: formatDateHeading(dk),
          items: [],
          totalSeconds: 0,
        });
      }
      groups[idx].items.push(r);
      groups[idx].totalSeconds += r.durationSeconds || 0;
    });
    return groups;
  }, [recordings]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!audioFile || !selectedCandidateId) return;
    setUploadError("");
    setUploading(true);
    try {
      const uploaded = await uploadAudioToCloudinary(audioFile);
      await api.post("/api/recordings", {
        candidateId: selectedCandidateId,
        ...(isAdmin && uploadEmployeeId ? { employeeId: uploadEmployeeId } : {}),
        audioUrl: uploaded.secureUrl,
        cloudinaryPublicId: uploaded.publicId,
        durationSeconds: uploaded.duration,
        fileSizeBytes: uploaded.bytes,
        mimeType: audioFile.type || "audio/mpeg",
        originalFileName: audioFile.name,
        remarks,
      });
      setUploadOpen(false);
      setAudioFile(null);
      setRemarks("");
      setSelectedCandidateId("");
      setUploadEmployeeId("");
      loadData();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const deleteRecording = async (id: string) => {
    if (!confirm("Delete this call recording permanently?")) return;
    await api.delete(`/api/recordings/${id}`);
    loadData();
  };

  const exportCsv = () => {
    if (recordings.length === 0) return;
    exportToCsv(
      `call_recordings_page_${page}.csv`,
      recordings.map((r) => ({
        Candidate: r.candidateId?.name || "",
        Phone: r.candidateId?.phone || "",
        Employee: r.employeeId?.name || "",
        FileName: r.originalFileName,
        RecordedAt: formatDateTime(r.recordedAt),
        Duration: formatDuration(r.durationSeconds),
        Size: formatBytes(r.fileSizeBytes),
        Remarks: r.remarks || "",
        AudioURL: r.audioUrl,
      }))
    );
  };

  const handleJumpPage = (e: React.FormEvent) => {
    e.preventDefault();
    const target = Number(jumpPageInput);
    if (!Number.isFinite(target) || target < 1 || target > totalPages) return;
    setPage(Math.floor(target));
    setJumpPageInput("");
  };

  const startRow = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const endRow = Math.min(totalCount, page * pageSize);

  const renderRecordingCard = (r: RecordingRow) => (
    <div
      key={r._id}
      className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-indigo-50/25 transition"
    >
      <div className="flex items-start gap-3.5 min-w-0">
        <AvatarInitials name={r.candidateId?.name || "Audio"} size="lg" />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {r.candidateId ? (
              <Link
                href={`/candidates/${r.candidateId._id}`}
                className="font-bold text-slate-900 hover:text-[#4C5CE5] text-sm"
              >
                {r.candidateId.name}{" "}
                <span className="font-mono text-xs text-slate-500 font-normal">
                  ({r.candidateId.phone})
                </span>
              </Link>
            ) : (
              <span className="font-bold text-slate-900 text-sm">Candidate</span>
            )}
            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#EEF2FF] text-[#4C5CE5]">
              {r.employeeId?.name || "Staff"}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1">
              <Mic className="w-3.5 h-3.5 text-teal-600" />
              {r.originalFileName}
            </span>
            <span>•</span>
            <span>{formatDateTime(r.recordedAt)}</span>
            <span>•</span>
            <span className="font-semibold text-slate-700">
              {formatDuration(r.durationSeconds)}
            </span>
            <span>•</span>
            <span>{formatBytes(r.fileSizeBytes)}</span>
          </p>
          {r.remarks && (
            <p className="text-xs text-slate-700 mt-1 bg-slate-50 px-2.5 py-1 rounded-lg inline-block">
              {r.remarks}
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <audio
          controls
          preload="none"
          src={r.audioUrl}
          className="h-9 max-w-[260px] sm:max-w-[300px]"
        />
        <a
          href={r.audioUrl}
          download={r.originalFileName}
          target="_blank"
          rel="noreferrer"
          className="p-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
          title="Download Audio"
        >
          <Download className="w-4 h-4" />
        </a>
        <button
          onClick={() => deleteRecording(r._id)}
          className="p-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer"
          title="Delete Recording"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  return (
    <AppShell
      title="Call Recording Vault"
      subtitle="Stream, audit, search & download employee-candidate call recordings synced via Cloudinary"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportCsv}
            disabled={recordings.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white hover:bg-[#EEF2FF] text-[#4C5CE5] text-xs font-semibold shadow-2xs disabled:opacity-50 cursor-pointer transition"
          >
            <Download className="w-3.5 h-3.5" />
            Export Index
          </button>
          <button
            onClick={() => {
              setUploadError("");
              setCandSearchInput("");
              setUploadOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#4C5CE5] hover:bg-[#3e4ed6] text-white text-xs font-semibold shadow-sm shadow-[#4C5CE5]/25 cursor-pointer transition"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload Recording
          </button>
        </div>
      }
    >
      {error && (
        <div className="mb-4 p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-semibold">
          {error}
        </div>
      )}

      {/* Top KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <div className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)]">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Total Recordings</span>
            <FileAudio className="w-4 h-4 text-[#4C5CE5]" />
          </div>
          <p className="text-2xl font-bold text-[#141b2d] mt-1.5 tabular-nums">
            {stats.totalRecordings.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Synced from Flutter + Web
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setExactDate("");
            setFromDate("");
            setToDate("");
            setDatePreset(datePreset === "today" ? "" : "today");
            setPage(1);
          }}
          className={`text-left p-4 rounded-[22px] bg-white border transition cursor-pointer shadow-[0_2px_12px_rgba(20,27,45,0.03)] ${
            datePreset === "today"
              ? "border-[#4C5CE5] ring-2 ring-[#4C5CE5]/15"
              : "border-transparent hover:border-slate-200"
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Today&apos;s Recordings</span>
            <Calendar className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold text-emerald-600 mt-1.5 tabular-nums">
            {stats.todayRecordingsCount.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Click to filter today
          </p>
        </button>

        <div className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)]">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Total Audio Length</span>
            <Clock className="w-4 h-4 text-indigo-500" />
          </div>
          <p className="text-2xl font-bold text-[#141b2d] mt-1.5 tabular-nums">
            {formatDuration(stats.totalDurationSeconds)}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Recorded call conversations
          </p>
        </div>

        <div className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)]">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Cloudinary Storage</span>
            <HardDrive className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-bold text-[#141b2d] mt-1.5 tabular-nums">
            {formatBytes(stats.totalFileSizeBytes)}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1">
            <ShieldCheck className="w-3 h-3 text-emerald-600" />
            Staff access:{" "}
            {employeeAccessAllowed ? "Enabled" : "Admin-Only"}
          </p>
        </div>
      </div>

      {/* View Mode Toggle */}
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
            Date-Wise Vault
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
            Flat List
          </button>
        </div>

        <span className="text-xs text-slate-500 font-semibold">
          {totalCount.toLocaleString()} audio recordings
        </span>
      </div>

      {/* Filter Toolbar */}
      <SurfaceCard className="p-4 mb-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mr-1">
              Quick Date:
            </span>
            {[
              { key: "", label: "All Dates" },
              { key: "today", label: "Today" },
              { key: "yesterday", label: "Yesterday" },
              { key: "last7days", label: "Last 7 Days" },
              { key: "thisMonth", label: "This Month" },
            ].map((p) => {
              const active =
                !exactDate && !fromDate && !toDate && datePreset === p.key;
              return (
                <button
                  key={p.key || "all"}
                  type="button"
                  onClick={() => {
                    setExactDate("");
                    setFromDate("");
                    setToDate("");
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
            <span className="text-slate-400 font-semibold">Per Page:</span>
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

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search candidate, mobile, filename, remarks..."
              className="w-full pl-10 pr-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 transition"
            />
          </div>

          <input
            type="date"
            title="Exact Date"
            value={exactDate}
            onChange={(e) => {
              setExactDate(e.target.value);
              setFromDate("");
              setToDate("");
              setDatePreset("");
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
            <option value="newest">Sort: Newest Recorded</option>
            <option value="oldest">Sort: Oldest Recorded</option>
            <option value="longest">Sort: Longest Duration</option>
            <option value="largest">Sort: Largest File Size</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-500 font-semibold">Custom Range:</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setExactDate("");
                setDatePreset("");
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
                setDatePreset("");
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

        {isAdmin && employees.length > 0 && (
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

      {/* Vault List / Date-Wise View */}
      <SurfaceCard className="overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-slate-400 text-xs">
            Loading audio vault...
          </div>
        ) : recordings.length === 0 ? (
          <EmptyState
            icon={Headphones}
            title="No call recordings found"
            description={
              hasAnyFilter
                ? "Try clearing your active search, date, or employee filters."
                : "Upload recordings manually or auto-sync them from the Flutter Android app."
            }
            action={
              hasAnyFilter ? (
                <button
                  onClick={resetAllFilters}
                  className="px-4 py-2 rounded-full bg-[#4C5CE5] text-white text-xs font-bold cursor-pointer"
                >
                  Reset Filters
                </button>
              ) : (
                <button
                  onClick={() => setUploadOpen(true)}
                  className="px-4 py-2 rounded-full bg-[#4C5CE5] text-white text-xs font-bold cursor-pointer"
                >
                  + Upload Recording
                </button>
              )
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
                  <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-600">
                    <span className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200">
                      {group.items.length} clips
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200">
                      {formatDuration(group.totalSeconds)} audio
                    </span>
                  </div>
                </div>
                <div className="divide-y divide-slate-100">
                  {group.items.map(renderRecordingCard)}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {recordings.map(renderRecordingCard)}
          </div>
        )}

        {/* Pagination Bar */}
        <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/40 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
          <span>
            Showing{" "}
            <strong>
              {startRow.toLocaleString()}–{endRow.toLocaleString()}
            </strong>{" "}
            of <strong>{totalCount.toLocaleString()}</strong> recordings (Page{" "}
            <strong>{page.toLocaleString()}</strong> of{" "}
            <strong>{totalPages.toLocaleString()}</strong>)
          </span>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              <button
                disabled={page <= 1}
                onClick={() => setPage(1)}
                title="First Page"
                className="p-1.5 rounded-xl border border-slate-200 bg-white disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
              >
                <ChevronsLeft className="w-4 h-4" />
              </button>
              <button
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                title="Previous Page"
                className="p-1.5 rounded-xl border border-slate-200 bg-white disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              {getVisiblePageNumbers(page, totalPages).map((item, idx) =>
                item === "..." ? (
                  <span key={`dots-${idx}`} className="px-1.5 text-slate-400">
                    ...
                  </span>
                ) : (
                  <button
                    key={item}
                    onClick={() => setPage(item)}
                    className={`min-w-8 h-8 px-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                      page === item
                        ? "bg-[#4C5CE5] text-white shadow-xs"
                        : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {item}
                  </button>
                )
              )}

              <button
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                title="Next Page"
                className="p-1.5 rounded-xl border border-slate-200 bg-white disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                disabled={page >= totalPages}
                onClick={() => setPage(totalPages)}
                title="Last Page"
                className="p-1.5 rounded-xl border border-slate-200 bg-white disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
              >
                <ChevronsRight className="w-4 h-4" />
              </button>
            </div>

            {totalPages > 5 && (
              <form onSubmit={handleJumpPage} className="flex items-center gap-1">
                <input
                  type="number"
                  min={1}
                  max={totalPages}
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

      {/* Upload Recording Modal */}
      <Modal
        open={uploadOpen}
        onClose={() => !uploading && setUploadOpen(false)}
        title="Upload Call Recording"
        subtitle="Direct signed upload to Cloudinary — bypasses Vercel payload limits"
      >
        {uploadError && (
          <div className="mb-3 p-3 rounded-xl bg-[#FDECEC] text-[#D93025] text-xs font-semibold">
            {uploadError}
          </div>
        )}
        <form onSubmit={handleUpload} className="space-y-4">
          <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
            <label className="block text-xs font-bold text-slate-700">
              Search & Select Candidate *
            </label>
            <input
              value={candSearchInput}
              onChange={(e) => setCandSearchInput(e.target.value)}
              placeholder="Type candidate name or mobile number..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
            />
            <select
              required
              value={selectedCandidateId}
              onChange={(e) => setSelectedCandidateId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
            >
              <option value="">
                {searchingCands
                  ? "Searching candidates..."
                  : `-- Select from ${candidates.length} matching candidates --`}
              </option>
              {candidates.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name} ({c.phone}) {c.city ? `• ${c.city}` : ""}
                </option>
              ))}
            </select>
          </div>

          {isAdmin && employees.length > 0 && (
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Recording Employee (Optional)
              </label>
              <select
                value={uploadEmployeeId}
                onChange={(e) => setUploadEmployeeId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
              >
                <option value="">-- Auto (Lead Owner / Admin) --</option>
                {employees.map((emp) => (
                  <option key={emp._id} value={emp._id}>
                    {emp.name} ({emp.employeeCode})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Audio File (MP3 / WAV / M4A / AMR / AAC / OGG) *
            </label>
            <input
              type="file"
              required
              accept="audio/*"
              onChange={(e) => setAudioFile(e.target.files?.[0] || null)}
              className="block w-full text-sm text-slate-600 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-[#EEF2FF] file:text-[#4C5CE5]"
            />
            {audioFile && (
              <p className="text-[11px] text-slate-500 mt-1">
                Selected: <strong>{audioFile.name}</strong> (
                {formatBytes(audioFile.size)})
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Remarks / Call Context
            </label>
            <input
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Optional note..."
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={uploading}
              onClick={() => setUploadOpen(false)}
              className="px-4 py-2 rounded-full border border-slate-200 text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={uploading}
              className="px-5 py-2.5 rounded-full bg-[#4C5CE5] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
            >
              {uploading ? "Uploading to Cloudinary..." : "Upload Audio"}
            </button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
