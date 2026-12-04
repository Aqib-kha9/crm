"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import {
  Plus,
  Edit3,
  Trash2,
  FileSpreadsheet,
  Search,
  Download,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Check,
  BadgeIndianRupee,
  Landmark,
  Clock,
  CheckCircle2,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { Modal } from "@/components/Modal";
import { AvatarInitials, EmptyState, SurfaceCard } from "@/components/UiPrimitives";
import { useAuth } from "@/components/AuthProvider";
import {
  api,
  exportToCsv,
  formatCurrencyINR,
  formatDateTime,
} from "@/lib/client-api";

interface FileRow {
  _id: string;
  candidateId?: {
    _id: string;
    name: string;
    phone: string;
    city?: string;
    productType?: string;
    requestedAmount?: number;
  };
  employeeId?: { _id: string; name: string; employeeCode: string };
  bankOrNbfcName: string;
  fileNumber: string;
  productType: string;
  loginAmount: number;
  loginDate: string;
  loginStatus: string;
  disbursementStatus: string;
  disbursedAmount: number;
  disbursedDate?: string | null;
  remarks?: string;
}

interface CandidateOption {
  _id: string;
  name: string;
  phone: string;
  city?: string;
  productType?: string;
  requestedAmount?: number;
}

interface EmployeeOption {
  _id: string;
  name: string;
  employeeCode: string;
  isActive: boolean;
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

const BANK_PRESETS = [
  "HDFC Bank",
  "ICICI Bank",
  "Axis Bank",
  "Kotak Mahindra",
  "Bajaj Finserv",
  "Tata Capital",
  "SBI Home Loans",
];

const PRODUCT_PRESETS = [
  "Personal Loan",
  "Business Loan",
  "Home Loan",
  "Loan Against Property",
  "Car Loan",
  "Credit Card",
];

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

export default function FileLoginsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";

  const [files, setFiles] = useState<FileRow[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [banks, setBanks] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const [stats, setStats] = useState({
    totalFiles: 0,
    totalLoginAmount: 0,
    totalDisbursedAmount: 0,
    disbursedCount: 0,
    approvedCount: 0,
    pendingOrQueryCount: 0,
  });

  // Filters & Pagination
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [loginStatusFilter, setLoginStatusFilter] = useState("");
  const [disburseFilter, setDisburseFilter] = useState("");
  const [bankFilter, setBankFilter] = useState("");
  const [productFilter, setProductFilter] = useState("");
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[]>([]);
  const [datePreset, setDatePreset] = useState<
    "" | "today" | "yesterday" | "last7days" | "thisMonth"
  >("");
  const [monthFilter, setMonthFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [sortBy, setSortBy] = useState("newest");

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [jumpPageInput, setJumpPageInput] = useState("");
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  // Create / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<FileRow | null>(null);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  const [candSearchInput, setCandSearchInput] = useState("");
  const [candidateOptions, setCandidateOptions] = useState<CandidateOption[]>([]);
  const [searchingCands, setSearchingCands] = useState(false);

  const [form, setForm] = useState({
    candidateId: "",
    employeeId: "",
    bankOrNbfcName: "",
    fileNumber: "",
    productType: "Personal Loan",
    loginAmount: "0",
    loginStatus: "Logged In",
    disbursementStatus: "Pending",
    disbursedAmount: "0",
    disbursedDate: "",
    remarks: "",
  });

  // Export CSV Modal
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
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Live candidate search inside Create modal (scales to 60k leads)
  useEffect(() => {
    if (!modalOpen || editing) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearchingCands(true);
      try {
        const qs = new URLSearchParams({ limit: "25" });
        if (candSearchInput.trim()) qs.set("search", candSearchInput.trim());
        const res = await api.get<{ candidates: CandidateOption[] }>(
          `/api/candidates?${qs.toString()}`
        );
        if (!cancelled) setCandidateOptions(res.candidates);
      } finally {
        if (!cancelled) setSearchingCands(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [modalOpen, editing, candSearchInput]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        limit: String(pageSize),
        sortBy,
        includeStats: "true",
      });
      if (loginStatusFilter) qs.set("loginStatus", loginStatusFilter);
      if (disburseFilter) qs.set("disbursementStatus", disburseFilter);
      if (bankFilter) qs.set("bank", bankFilter);
      if (productFilter) qs.set("productType", productFilter);
      if (selectedEmployeeIds.length > 0) {
        qs.set("employeeIds", selectedEmployeeIds.join(","));
      }
      if (search) qs.set("search", search);

      if (fromDate || toDate) {
        if (fromDate) qs.set("fromDate", fromDate);
        if (toDate) qs.set("toDate", toDate);
      } else if (monthFilter) {
        qs.set("monthKey", monthFilter);
      } else if (datePreset) {
        qs.set("datePreset", datePreset);
      }

      const res = await api.get<{
        files: FileRow[];
        pagination: { total: number; totalPages: number };
        employees?: EmployeeOption[];
        banks?: string[];
        stats?: typeof stats;
      }>(`/api/file-logins?${qs.toString()}`);

      setFiles(res.files);
      setTotalPages(res.pagination.totalPages);
      setTotalCount(res.pagination.total);
      if (res.employees?.length) setEmployees(res.employees);
      if (res.banks?.length) setBanks(res.banks);
      if (res.stats) setStats(res.stats);
    } finally {
      setLoading(false);
    }
  }, [
    page,
    pageSize,
    sortBy,
    loginStatusFilter,
    disburseFilter,
    bankFilter,
    productFilter,
    selectedEmployeeIds,
    search,
    fromDate,
    toDate,
    monthFilter,
    datePreset,
  ]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const hasAnyFilter = Boolean(
    search ||
      loginStatusFilter ||
      disburseFilter ||
      bankFilter ||
      productFilter ||
      selectedEmployeeIds.length > 0 ||
      datePreset ||
      monthFilter ||
      fromDate ||
      toDate
  );

  const resetAllFilters = () => {
    setSearchInput("");
    setSearch("");
    setLoginStatusFilter("");
    setDisburseFilter("");
    setBankFilter("");
    setProductFilter("");
    setSelectedEmployeeIds([]);
    setDatePreset("");
    setMonthFilter("");
    setFromDate("");
    setToDate("");
    setSortBy("newest");
    setPage(1);
  };

  const openCreate = () => {
    setEditing(null);
    setFormError("");
    setCandSearchInput("");
    setForm({
      candidateId: "",
      employeeId: "",
      bankOrNbfcName: "",
      fileNumber: "",
      productType: "Personal Loan",
      loginAmount: "",
      loginStatus: "Logged In",
      disbursementStatus: "Pending",
      disbursedAmount: "0",
      disbursedDate: "",
      remarks: "",
    });
    setModalOpen(true);
  };

  const openEdit = (f: FileRow, presetDisbursed = false) => {
    setEditing(f);
    setFormError("");
    let localDisbDate = "";
    if (f.disbursedDate) {
      localDisbDate = new Date(f.disbursedDate).toISOString().slice(0, 10);
    } else if (presetDisbursed) {
      localDisbDate = new Date().toISOString().slice(0, 10);
    }

    setForm({
      candidateId: f.candidateId?._id || "",
      employeeId: f.employeeId?._id || "",
      bankOrNbfcName: f.bankOrNbfcName,
      fileNumber: f.fileNumber,
      productType: f.productType || "Personal Loan",
      loginAmount: String(f.loginAmount),
      loginStatus: presetDisbursed ? "Approved" : f.loginStatus,
      disbursementStatus: presetDisbursed ? "Disbursed" : f.disbursementStatus,
      disbursedAmount:
        presetDisbursed && (!f.disbursedAmount || f.disbursedAmount === 0)
          ? String(f.loginAmount)
          : String(f.disbursedAmount || 0),
      disbursedDate: localDisbDate,
      remarks: f.remarks || "",
    });
    setModalOpen(true);
  };

  const saveFile = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    setSaving(true);
    try {
      const payload = {
        candidateId: form.candidateId,
        ...(isAdmin && form.employeeId ? { employeeId: form.employeeId } : {}),
        bankOrNbfcName: form.bankOrNbfcName.trim(),
        fileNumber: form.fileNumber.trim(),
        productType: form.productType.trim() || "Personal Loan",
        loginAmount: Number(form.loginAmount || 0),
        loginStatus: form.loginStatus,
        disbursementStatus: form.disbursementStatus,
        disbursedAmount: Number(form.disbursedAmount || 0),
        disbursedDate: form.disbursedDate
          ? new Date(form.disbursedDate).toISOString()
          : null,
        remarks: form.remarks.trim(),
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
    } finally {
      setSaving(false);
    }
  };

  const deleteFile = async (id: string) => {
    if (!confirm("Delete this file login record?")) return;
    await api.delete(`/api/file-logins/${id}`);
    loadData();
  };

  const runCsvExport = async (e: React.FormEvent) => {
    e.preventDefault();
    setExportError("");

    const qs = new URLSearchParams({
      exportAll: "true",
      sortBy: "oldest",
    });

    let tag = "all";
    if (exportPeriodMode === "month") {
      if (!exportMonth) {
        setExportError("Please select a month.");
        return;
      }
      qs.set("monthKey", exportMonth);
      tag = exportMonth;
    } else if (exportPeriodMode === "range") {
      if (!exportFromDate && !exportToDate) {
        setExportError("Please select From Date or To Date.");
        return;
      }
      if (exportFromDate) qs.set("fromDate", exportFromDate);
      if (exportToDate) qs.set("toDate", exportToDate);
      tag = `${exportFromDate || "start"}_to_${exportToDate || "end"}`;
    } else {
      if (loginStatusFilter) qs.set("loginStatus", loginStatusFilter);
      if (disburseFilter) qs.set("disbursementStatus", disburseFilter);
      if (bankFilter) qs.set("bank", bankFilter);
      if (productFilter) qs.set("productType", productFilter);
      if (search) qs.set("search", search);
      if (fromDate) qs.set("fromDate", fromDate);
      if (toDate) qs.set("toDate", toDate);
      if (monthFilter) qs.set("monthKey", monthFilter);
      if (datePreset) qs.set("datePreset", datePreset);
      tag = monthFilter || datePreset || "filtered";
    }

    if (selectedEmployeeIds.length > 0) {
      qs.set("employeeIds", selectedEmployeeIds.join(","));
    }

    setExporting(true);
    try {
      const res = await api.get<{ files: FileRow[] }>(
        `/api/file-logins?${qs.toString()}`
      );
      const rows = res.files || [];
      if (rows.length === 0) {
        setExportError("No file logins match this selection.");
        return;
      }

      if (exportFormat === "summary") {
        const empMap = new Map<
          string,
          {
            name: string;
            code: string;
            totalFiles: number;
            approvedFiles: number;
            disbursedFiles: number;
            totalLoginAmt: number;
            totalDisbursedAmt: number;
          }
        >();

        rows.forEach((f) => {
          const eid = f.employeeId?._id || f.employeeId?.name || "unknown";
          const cur = empMap.get(eid) || {
            name: f.employeeId?.name || "Staff",
            code: f.employeeId?.employeeCode || "",
            totalFiles: 0,
            approvedFiles: 0,
            disbursedFiles: 0,
            totalLoginAmt: 0,
            totalDisbursedAmt: 0,
          };
          cur.totalFiles += 1;
          if (f.loginStatus === "Approved") cur.approvedFiles += 1;
          if (f.disbursementStatus === "Disbursed") cur.disbursedFiles += 1;
          cur.totalLoginAmt += f.loginAmount || 0;
          cur.totalDisbursedAmt += f.disbursedAmount || 0;
          empMap.set(eid, cur);
        });

        exportToCsv(
          `disbursement_summary_${tag}.csv`,
          Array.from(empMap.values()).map((g) => ({
            Employee: g.name,
            Code: g.code,
            FilesLoggedIn: g.totalFiles,
            ApprovedFiles: g.approvedFiles,
            DisbursedFiles: g.disbursedFiles,
            TotalLoginINR: g.totalLoginAmt,
            TotalDisbursedINR: g.totalDisbursedAmt,
          }))
        );
      } else {
        exportToCsv(
          `file_logins_${tag}.csv`,
          rows.map((f) => ({
            Candidate: f.candidateId?.name || "",
            Phone: f.candidateId?.phone || "",
            City: f.candidateId?.city || "",
            BankOrNBFC: f.bankOrNbfcName,
            FileNumber: f.fileNumber,
            Product: f.productType,
            Employee: f.employeeId?.name || "",
            LoginDate: formatDateTime(f.loginDate),
            LoginAmountINR: f.loginAmount,
            LoginStatus: f.loginStatus,
            DisbursementStatus: f.disbursementStatus,
            DisbursedAmountINR: f.disbursedAmount,
            DisbursedDate: f.disbursedDate ? formatDateTime(f.disbursedDate) : "",
            Remarks: f.remarks || "",
          }))
        );
      }
      setExportOpen(false);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "Export failed");
    } finally {
      setExporting(false);
    }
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

  const conversionPct =
    stats.totalLoginAmount > 0
      ? Math.round((stats.totalDisbursedAmount / stats.totalLoginAmount) * 100)
      : 0;

  return (
    <AppShell
      title="File Login & Disbursement Tracker"
      subtitle={`${stats.totalFiles.toLocaleString()} logged-in files • Total Disbursed: ${formatCurrencyINR(
        stats.totalDisbursedAmount
      )} (${conversionPct}% of login pipeline)`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setExportError("");
                setExportOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white hover:bg-[#EEF2FF] text-[#4C5CE5] text-xs font-semibold shadow-2xs transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          )}
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#4C5CE5] hover:bg-[#3e4ed6] text-white text-xs font-semibold shadow-sm shadow-[#4C5CE5]/25 cursor-pointer transition"
          >
            <Plus className="w-3.5 h-3.5" />
            New File Login
          </button>
        </div>
      }
    >
      {/* Interactive 4-Card KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <button
          type="button"
          onClick={() => {
            setLoginStatusFilter("");
            setDisburseFilter("");
            setPage(1);
          }}
          className={`text-left p-4 rounded-[22px] bg-white border transition cursor-pointer shadow-[0_2px_12px_rgba(20,27,45,0.03)] ${
            !loginStatusFilter && !disburseFilter
              ? "border-[#4C5CE5] ring-2 ring-[#4C5CE5]/15"
              : "border-transparent hover:border-slate-200"
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Total Logged Files</span>
            <FileSpreadsheet className="w-4 h-4 text-[#4C5CE5]" />
          </div>
          <p className="text-2xl font-bold text-[#141b2d] mt-1.5 tabular-nums">
            {stats.totalFiles.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Approved: <strong className="text-emerald-600">{stats.approvedCount}</strong>
          </p>
        </button>

        <div className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)]">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Total Login Value</span>
            <Landmark className="w-4 h-4 text-indigo-500" />
          </div>
          <p className="text-2xl font-bold text-[#4C5CE5] mt-1.5 tabular-nums">
            {formatCurrencyINR(stats.totalLoginAmount)}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Bank / NBFC pipeline value
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setDisburseFilter(
              disburseFilter === "Disbursed" ? "" : "Disbursed"
            );
            setLoginStatusFilter("");
            setPage(1);
          }}
          className={`text-left p-4 rounded-[22px] bg-white border transition cursor-pointer shadow-[0_2px_12px_rgba(20,27,45,0.03)] ${
            disburseFilter === "Disbursed"
              ? "border-emerald-500 ring-2 ring-emerald-500/20"
              : "border-transparent hover:border-slate-200"
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Total Disbursed Value</span>
            <BadgeIndianRupee className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold text-emerald-600 mt-1.5 tabular-nums">
            {formatCurrencyINR(stats.totalDisbursedAmount)}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            <strong>{stats.disbursedCount}</strong> disbursed ({conversionPct}%
            conversion)
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setLoginStatusFilter(
              loginStatusFilter === "Query Raised" ? "" : "Query Raised"
            );
            setDisburseFilter("");
            setPage(1);
          }}
          className={`text-left p-4 rounded-[22px] bg-white border transition cursor-pointer shadow-[0_2px_12px_rgba(20,27,45,0.03)] ${
            loginStatusFilter === "Query Raised"
              ? "border-amber-400 ring-2 ring-amber-400/20"
              : "border-transparent hover:border-slate-200"
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>In Process / Query</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-bold text-amber-600 mt-1.5 tabular-nums">
            {stats.pendingOrQueryCount.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Click to inspect Query Raised
          </p>
        </button>
      </div>

      {/* Pipeline Quick Filter Bar + Filters */}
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
                !monthFilter && !fromDate && !toDate && datePreset === p.key;
              return (
                <button
                  key={p.key || "all"}
                  type="button"
                  onClick={() => {
                    setMonthFilter("");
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

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search candidate, mobile, file #, bank..."
              className="w-full pl-10 pr-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 transition"
            />
          </div>

          <select
            value={bankFilter}
            onChange={(e) => {
              setBankFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-slate-50/50 focus:bg-white"
          >
            <option value="">All Banks / NBFCs</option>
            {banks.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>

          <select
            value={loginStatusFilter}
            onChange={(e) => {
              setLoginStatusFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-slate-50/50 focus:bg-white"
          >
            <option value="">All Login Statuses</option>
            {LOGIN_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={disburseFilter}
            onChange={(e) => {
              setDisburseFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-slate-50/50 focus:bg-white"
          >
            <option value="">All Disbursements</option>
            {DISBURSE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-slate-50/50 focus:bg-white"
          >
            <option value="newest">Sort: Newest Login</option>
            <option value="oldest">Sort: Oldest Login</option>
            <option value="login_amt">Sort: Highest Login ₹</option>
            <option value="disbursed_amt">Sort: Highest Disbursed ₹</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={productFilter}
              onChange={(e) => {
                setProductFilter(e.target.value);
                setPage(1);
              }}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50/50 text-xs"
            >
              <option value="">All Loan Products</option>
              {PRODUCT_PRESETS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <input
              type="month"
              title="Filter by Month"
              value={monthFilter}
              onChange={(e) => {
                setMonthFilter(e.target.value);
                setFromDate("");
                setToDate("");
                setDatePreset("");
                setPage(1);
              }}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50/50 text-xs"
            />
            <span className="text-slate-400">or</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setMonthFilter("");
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
                setMonthFilter("");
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

      {/* Main File Logins Table */}
      <SurfaceCard className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50/90 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200/80">
              <tr>
                <th className="py-3.5 px-5">Candidate</th>
                <th className="py-3.5 px-4">Bank / File No</th>
                <th className="py-3.5 px-4">Employee & Date</th>
                <th className="py-3.5 px-4">Login Amt</th>
                <th className="py-3.5 px-4">Login Status</th>
                <th className="py-3.5 px-4">Disbursement</th>
                <th className="py-3.5 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td
                    colSpan={7}
                    className="py-10 text-center text-slate-400 text-xs"
                  >
                    Loading file logins...
                  </td>
                </tr>
              ) : files.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <EmptyState
                      icon={FileSpreadsheet}
                      title="No file logins found"
                      description={
                        hasAnyFilter
                          ? "Try clearing your active bank, status, date, or employee filters."
                          : "Create a file login record to track bank processing and disbursements."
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
                            onClick={openCreate}
                            className="px-4 py-2 rounded-full bg-[#4C5CE5] text-white text-xs font-bold cursor-pointer"
                          >
                            + New File Login
                          </button>
                        )
                      }
                    />
                  </td>
                </tr>
              ) : (
                files.map((f) => (
                  <tr key={f._id} className="hover:bg-indigo-50/30 transition">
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
                              className="font-bold text-slate-900 hover:text-[#4C5CE5] text-xs"
                            >
                              {f.candidateId.name}
                            </Link>
                          ) : (
                            <span className="font-bold text-slate-500 text-xs">
                              Candidate
                            </span>
                          )}
                          <p className="text-[11px] text-slate-400 font-mono">
                            {f.candidateId?.phone}
                            {f.candidateId?.city
                              ? ` • ${f.candidateId.city}`
                              : ""}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <p className="font-bold text-slate-900">
                        {f.bankOrNbfcName}
                      </p>
                      <p className="text-slate-500">
                        <span className="font-mono font-semibold">
                          #{f.fileNumber}
                        </span>{" "}
                        • {f.productType}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <p className="font-semibold text-slate-800">
                        {f.employeeId?.name}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {formatDateTime(f.loginDate)}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-xs font-bold tabular-nums text-slate-800">
                      {formatCurrencyINR(f.loginAmount)}
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusBadge status={f.loginStatus} />
                      {f.remarks && (
                        <p className="text-[11px] text-slate-400 mt-1 max-w-[160px] truncate">
                          {f.remarks}
                        </p>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <StatusBadge status={f.disbursementStatus} />
                      <p
                        className={`font-bold mt-1 tabular-nums ${
                          f.disbursementStatus === "Disbursed"
                            ? "text-emerald-700"
                            : "text-slate-700"
                        }`}
                      >
                        {formatCurrencyINR(f.disbursedAmount)}
                      </p>
                    </td>
                    <td className="py-3.5 px-5">
                      <div className="flex justify-end gap-1.5">
                        {f.disbursementStatus !== "Disbursed" &&
                          f.loginStatus !== "Rejected" && (
                            <button
                              onClick={() => openEdit(f, true)}
                              title="Mark as Disbursed"
                              className="p-2 rounded-xl bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        <button
                          onClick={() => openEdit(f)}
                          title="Edit File Login"
                          className="p-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => deleteFile(f._id)}
                          title="Delete"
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
        </div>

        {/* Production Pagination Bar */}
        <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/40 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
          <span>
            Showing{" "}
            <strong>
              {startRow.toLocaleString()}–{endRow.toLocaleString()}
            </strong>{" "}
            of <strong>{totalCount.toLocaleString()}</strong> files (Page{" "}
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

      {/* Create / Edit File Login Modal */}
      <Modal
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={
          editing
            ? `Update File — ${editing.candidateId?.name || ""}`
            : "Log New Bank / NBFC File"
        }
        maxWidthClass="max-w-2xl"
      >
        {formError && (
          <div className="mb-3 p-3 rounded-xl bg-[#FDECEC] text-[#D93025] text-xs font-semibold">
            {formError}
          </div>
        )}
        <form onSubmit={saveFile} className="space-y-4">
          {!editing && (
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <label className="block text-xs font-bold text-slate-700">
                Search & Select Candidate *
              </label>
              <input
                value={candSearchInput}
                onChange={(e) => setCandSearchInput(e.target.value)}
                placeholder="Type candidate name or mobile number to search..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
              />
              <select
                required
                value={form.candidateId}
                onChange={(e) => {
                  const cid = e.target.value;
                  const picked = candidateOptions.find((c) => c._id === cid);
                  setForm((prev) => ({
                    ...prev,
                    candidateId: cid,
                    productType: picked?.productType || prev.productType,
                    loginAmount:
                      picked?.requestedAmount && picked.requestedAmount > 0
                        ? String(picked.requestedAmount)
                        : prev.loginAmount,
                  }));
                }}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
              >
                <option value="">
                  {searchingCands
                    ? "Searching candidates..."
                    : `-- Select from ${candidateOptions.length} matching candidates --`}
                </option>
                {candidateOptions.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.name} ({c.phone}) {c.city ? `• ${c.city}` : ""}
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
                placeholder="e.g. HDFC Bank"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
              <div className="flex flex-wrap gap-1 mt-1.5">
                {BANK_PRESETS.slice(0, 5).map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => setForm({ ...form, bankOrNbfcName: b })}
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer ${
                      form.bankOrNbfcName === b
                        ? "bg-[#4C5CE5] text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-[#EEF2FF]"
                    }`}
                  >
                    {b}
                  </button>
                ))}
              </div>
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
                placeholder="e.g. HDFC-90421"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Product / Loan Type
              </label>
              <input
                value={form.productType}
                onChange={(e) =>
                  setForm({ ...form, productType: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
              <div className="flex flex-wrap gap-1 mt-1.5">
                {PRODUCT_PRESETS.slice(0, 4).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setForm({ ...form, productType: p })}
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer ${
                      form.productType === p
                        ? "bg-[#4C5CE5] text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-[#EEF2FF]"
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Login Amount (₹)
              </label>
              <input
                type="number"
                min={0}
                required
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
                Disbursed Amount (₹)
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

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Disbursed Date (Optional)
              </label>
              <input
                type="date"
                value={form.disbursedDate}
                onChange={(e) =>
                  setForm({ ...form, disbursedDate: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>
          </div>

          {!editing && isAdmin && employees.length > 0 && (
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Credit Employee (Optional — defaults to Lead Owner)
              </label>
              <select
                value={form.employeeId}
                onChange={(e) =>
                  setForm({ ...form, employeeId: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
              >
                <option value="">-- Auto (Assigned Lead Owner / Admin) --</option>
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
              Bank / Processing Remarks
            </label>
            <textarea
              rows={2}
              value={form.remarks}
              onChange={(e) => setForm({ ...form, remarks: e.target.value })}
              placeholder="e.g. Docs verified, awaiting disbursement UTR..."
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-full border border-slate-200 text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-full bg-[#4C5CE5] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {saving
                ? "Saving..."
                : editing
                  ? "Update File Record"
                  : "Save File Login"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Export CSV Modal */}
      <Modal
        open={exportOpen}
        onClose={() => !exporting && setExportOpen(false)}
        title="Export File Logins & Disbursals (CSV)"
        subtitle="Download month-wise or custom duration bank login sheets & employee disbursement summaries"
        maxWidthClass="max-w-lg"
      >
        {exportError && (
          <div className="mb-3 p-3 rounded-xl bg-[#FDECEC] text-[#D93025] text-xs font-semibold">
            {exportError}
          </div>
        )}
        <form onSubmit={runCsvExport} className="space-y-4">
          <div className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
              1. Export Period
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
                      : "bg-white border-slate-200 text-slate-700"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {exportPeriodMode === "month" && (
              <input
                type="month"
                value={exportMonth}
                onChange={(e) => setExportMonth(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
              />
            )}

            {exportPeriodMode === "range" && (
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="date"
                  value={exportFromDate}
                  onChange={(e) => setExportFromDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
                />
                <input
                  type="date"
                  value={exportToDate}
                  onChange={(e) => setExportToDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
                />
              </div>
            )}
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
              2. Format
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setExportFormat("detailed")}
                className={`p-3 rounded-xl border text-left text-xs cursor-pointer ${
                  exportFormat === "detailed"
                    ? "bg-[#EEF2FF] border-[#4C5CE5] font-bold"
                    : "bg-white border-slate-200"
                }`}
              >
                Detailed Bank Files CSV
              </button>
              <button
                type="button"
                onClick={() => setExportFormat("summary")}
                className={`p-3 rounded-xl border text-left text-xs cursor-pointer ${
                  exportFormat === "summary"
                    ? "bg-[#EEF2FF] border-[#4C5CE5] font-bold"
                    : "bg-white border-slate-200"
                }`}
              >
                Employee Disbursal Summary
              </button>
            </div>
          </div>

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
              {exporting ? "Downloading..." : "Download CSV"}
            </button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
