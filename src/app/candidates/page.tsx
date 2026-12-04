"use client";

import React, { useEffect, useState, useCallback, useMemo } from "react";
import Link from "next/link";
import * as XLSX from "xlsx";
import {
  Plus,
  Upload,
  Search,
  Phone,
  PhoneCall,
  Edit3,
  Trash2,
  Eye,
  FileSpreadsheet,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Download,
  Users,
  CloudUpload,
  Shuffle,
  Layers,
  UserCheck,
  UserX,
  RotateCcw,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { Modal } from "@/components/Modal";
import {
  BulkAssignModal,
  type BulkEmployeeItem,
  type BulkBatchOption,
} from "@/components/BulkAssignModal";
import { BulkDeleteModal } from "@/components/BulkDeleteModal";
import { AvatarInitials, EmptyState, SurfaceCard } from "@/components/UiPrimitives";
import { useAuth } from "@/components/AuthProvider";
import { api, formatCurrencyINR, formatDateTime, exportToCsv } from "@/lib/client-api";

interface EmployeeOption {
  _id: string;
  name: string;
  employeeCode: string;
  isActive: boolean;
}

interface CandidateRow {
  _id: string;
  name: string;
  phone: string;
  alternatePhone?: string;
  email?: string;
  city?: string;
  state?: string;
  source?: string;
  productType?: string;
  requestedAmount?: number;
  status: string;
  assignedTo?: { _id: string; name: string; employeeCode: string } | null;
  monthKey: string;
  totalCalls: number;
  lastCallStatus?: string;
  nextFollowUpAt?: string | null;
  notes?: string;
}

interface UploadBatchRow {
  _id: string;
  batchName: string;
  fileName: string;
  monthKey: string;
  totalRows: number;
  insertedCount: number;
  duplicateCount: number;
  errorCount: number;
  status: string;
  createdAt: string;
  importErrors?: Array<{
    rowNumber: number;
    phone?: string;
    name?: string;
    reason: string;
  }>;
}

const STATUS_OPTIONS = [
  "New",
  "Received",
  "Not Received",
  "Busy",
  "Switched Off",
  "Call Back",
  "Interested",
  "Not Interested",
  "File Logged In",
  "Disbursed",
  "Other",
];

const CALL_STATUSES = [
  "Received",
  "Not Received",
  "Busy",
  "Switched Off",
  "Call Back",
  "Interested",
  "Not Interested",
  "Other",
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

export default function CandidatesPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";

  const [candidates, setCandidates] = useState<CandidateRow[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [batches, setBatches] = useState<UploadBatchRow[]>([]);
  const [batchOptions, setBatchOptions] = useState<BulkBatchOption[]>([]);
  const [poolStats, setPoolStats] = useState({
    totalLeads: 0,
    unassignedCount: 0,
    assignedCount: 0,
  });
  const [employeeLeadCountMap, setEmployeeLeadCountMap] = useState<
    Record<string, number>
  >({});

  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"list" | "batches">("list");

  // Server-side filters & pagination
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [assignedFilter, setAssignedFilter] = useState("");
  const [batchFilter, setBatchFilter] = useState("");
  const [monthFilter, setMonthFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [sortBy, setSortBy] = useState("updated");

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [jumpPageInput, setJumpPageInput] = useState("");
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  const [selectedCandidateIds, setSelectedCandidateIds] = useState<string[]>([]);
  const [errorBatch, setErrorBatch] = useState<UploadBatchRow | null>(null);
  const [formError, setFormError] = useState("");
  const [callError, setCallError] = useState("");
  const [bulkError, setBulkError] = useState("");

  // Modals
  const [bulkAssignOpen, setBulkAssignOpen] = useState(false);
  const [bulkAssignBatchId, setBulkAssignBatchId] = useState<string | undefined>(
    undefined
  );
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CandidateRow | null>(null);
  const [formState, setFormState] = useState({
    name: "",
    phone: "",
    alternatePhone: "",
    email: "",
    city: "",
    state: "",
    productType: "",
    requestedAmount: "0",
    status: "New",
    assignedTo: "",
    notes: "",
  });

  const [callTarget, setCallTarget] = useState<CandidateRow | null>(null);
  const [callForm, setCallForm] = useState({
    callStatus: "Received",
    durationSeconds: "60",
    remarks: "",
    followUpDate: "",
    followUpNotes: "",
  });

  // Bulk Excel upload state
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkFileName, setBulkFileName] = useState("");
  const [bulkBatchName, setBulkBatchName] = useState("");
  const [bulkMonthKey, setBulkMonthKey] = useState(
    new Date().toISOString().slice(0, 7)
  );
  const [allocationMode, setAllocationMode] = useState<
    "unassigned" | "round_robin" | "specific_employee"
  >("unassigned");
  const [selectedEmpIds, setSelectedEmpIds] = useState<string[]>([]);
  const [parsedRows, setParsedRows] = useState<Record<string, unknown>[]>([]);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadingBulk, setUploadingBulk] = useState(false);
  const [bulkResult, setBulkResult] = useState<{
    batchId: string;
    totalRows: number;
    insertedCount: number;
    duplicateCount: number;
    errorCount: number;
  } | null>(null);

  // Debounce search query for smooth 60k+ querying
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadCandidates = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        limit: String(pageSize),
        sortBy,
        includeStats: isAdmin ? "true" : "false",
      });
      if (search) qs.set("search", search);
      if (statusFilter) qs.set("status", statusFilter);
      if (assignedFilter) qs.set("assignedTo", assignedFilter);
      if (batchFilter) qs.set("uploadBatchId", batchFilter);
      if (monthFilter) qs.set("monthKey", monthFilter);
      if (dateFilter) qs.set("dateKey", dateFilter);

      const res = await api.get<{
        candidates: CandidateRow[];
        pagination: { total: number; totalPages: number };
        employees: EmployeeOption[];
        poolStats?: {
          totalLeads: number;
          unassignedCount: number;
          assignedCount: number;
        };
        employeeLeadCounts?: Array<{ employeeId: string; count: number }>;
        batches?: BulkBatchOption[];
      }>(`/api/candidates?${qs.toString()}`);

      setCandidates(res.candidates);
      setSelectedCandidateIds([]);
      setTotalPages(res.pagination.totalPages);
      setTotalCount(res.pagination.total);
      if (res.employees?.length) setEmployees(res.employees);
      if (res.poolStats) setPoolStats(res.poolStats);
      if (res.batches) setBatchOptions(res.batches);
      if (res.employeeLeadCounts) {
        const map: Record<string, number> = {};
        res.employeeLeadCounts.forEach((row) => {
          map[row.employeeId] = row.count;
        });
        setEmployeeLeadCountMap(map);
      }
    } finally {
      setLoading(false);
    }
  }, [
    page,
    pageSize,
    sortBy,
    isAdmin,
    search,
    statusFilter,
    assignedFilter,
    batchFilter,
    monthFilter,
    dateFilter,
  ]);

  const loadBatches = useCallback(async () => {
    if (!isAdmin) return;
    const res = await api.get<{ batches: UploadBatchRow[] }>(
      "/api/candidates/batches"
    );
    setBatches(res.batches);
  }, [isAdmin]);

  useEffect(() => {
    loadCandidates();
  }, [loadCandidates]);

  useEffect(() => {
    if (activeTab === "batches") loadBatches();
  }, [activeTab, loadBatches]);

  const employeesWithCounts: BulkEmployeeItem[] = useMemo(
    () =>
      employees.map((e) => ({
        ...e,
        leadCount: employeeLeadCountMap[e._id] || 0,
      })),
    [employees, employeeLeadCountMap]
  );

  const activeFilterSnapshot = useMemo(
    () => ({
      search: search || undefined,
      status: statusFilter || undefined,
      assignedTo: assignedFilter || undefined,
      uploadBatchId: batchFilter || undefined,
      monthKey: monthFilter || undefined,
      dateKey: dateFilter || undefined,
    }),
    [search, statusFilter, assignedFilter, batchFilter, monthFilter, dateFilter]
  );

  const hasAnyFilter = Boolean(
    search ||
      statusFilter ||
      assignedFilter ||
      batchFilter ||
      monthFilter ||
      dateFilter
  );

  const resetAllFilters = () => {
    setSearchInput("");
    setSearch("");
    setStatusFilter("");
    setAssignedFilter("");
    setBatchFilter("");
    setMonthFilter("");
    setDateFilter("");
    setPage(1);
  };

  const openCreateModal = () => {
    setEditing(null);
    setFormError("");
    setFormState({
      name: "",
      phone: "",
      alternatePhone: "",
      email: "",
      city: "",
      state: "",
      productType: "",
      requestedAmount: "0",
      status: "New",
      assignedTo: "",
      notes: "",
    });
    setFormOpen(true);
  };

  const openEditModal = (c: CandidateRow) => {
    setEditing(c);
    setFormError("");
    setFormState({
      name: c.name,
      phone: c.phone,
      alternatePhone: c.alternatePhone || "",
      email: c.email || "",
      city: c.city || "",
      state: c.state || "",
      productType: c.productType || "",
      requestedAmount: String(c.requestedAmount || 0),
      status: c.status,
      assignedTo: c.assignedTo?._id || "",
      notes: c.notes || "",
    });
    setFormOpen(true);
  };

  const saveCandidate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    try {
      const payload = {
        ...formState,
        requestedAmount: Number(formState.requestedAmount || 0),
        assignedTo: formState.assignedTo || null,
      };
      if (editing) {
        await api.patch(`/api/candidates/${editing._id}`, payload);
      } else {
        await api.post("/api/candidates", payload);
      }
      setFormOpen(false);
      loadCandidates();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to save candidate");
    }
  };

  const deleteCandidate = async (id: string) => {
    if (!confirm("Delete this candidate and all linked logs?")) return;
    await api.delete(`/api/candidates/${id}`);
    loadCandidates();
  };

  const submitQuickCall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!callTarget) return;
    setCallError("");
    try {
      await api.post("/api/calls", {
        candidateId: callTarget._id,
        callStatus: callForm.callStatus,
        durationSeconds: Number(callForm.durationSeconds || 0),
        remarks: callForm.remarks,
        followUpDate: callForm.followUpDate
          ? new Date(callForm.followUpDate).toISOString()
          : null,
        followUpNotes: callForm.followUpNotes,
        source: "dialer",
      });
      setCallTarget(null);
      loadCandidates();
    } catch (err) {
      setCallError(err instanceof Error ? err.message : "Failed to log call");
    }
  };

  const handleExcelFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBulkError("");
    setBulkFileName(file.name);
    if (!bulkBatchName) {
      setBulkBatchName(file.name.replace(/\.(xlsx|xls|csv)$/i, ""));
    }
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const rawJson = XLSX.utils.sheet_to_json<Record<string, unknown>>(
        firstSheet,
        { defval: "" }
      );
      const normalized = rawJson.map((r, idx) => {
        const lowerMap: Record<string, unknown> = {};
        Object.entries(r).forEach(([k, v]) => {
          lowerMap[k.trim().toLowerCase()] = v;
        });
        return {
          rowNumber: idx + 2,
          name:
            lowerMap.name ||
            lowerMap["full name"] ||
            lowerMap["candidate name"] ||
            lowerMap["customer name"] ||
            lowerMap.candidate ||
            "",
          phone:
            lowerMap.number ||
            lowerMap.phone ||
            lowerMap.mobile ||
            lowerMap["mobile number"] ||
            lowerMap["mobile no"] ||
            lowerMap["phone number"] ||
            lowerMap["phone no"] ||
            lowerMap.contact ||
            lowerMap["contact no"] ||
            lowerMap["contact number"] ||
            lowerMap.whatsapp ||
            "",
          alternatePhone: lowerMap.alternatephone || lowerMap["alt phone"] || "",
          email: lowerMap.email || "",
          city:
            lowerMap.location ||
            lowerMap.city ||
            lowerMap.address ||
            lowerMap.area ||
            lowerMap.place ||
            "",
          state: lowerMap.state || "",
          source: lowerMap.source || "Excel Upload",
          productType:
            lowerMap.producttype ||
            lowerMap.product ||
            lowerMap.loan ||
            lowerMap["loan type"] ||
            "",
          requestedAmount:
            lowerMap.requestedamount ||
            lowerMap["loan amount"] ||
            lowerMap.amount ||
            0,
          status: lowerMap.status || "New",
          notes: lowerMap.notes || lowerMap.remarks || "",
        };
      });
      setParsedRows(normalized);
      setBulkResult(null);
      setUploadProgress(0);
    } catch (err) {
      setBulkError(
        err instanceof Error ? err.message : "Could not parse Excel/CSV file"
      );
    }
  };

  const runChunkedUpload = async () => {
    if (!parsedRows.length) return;
    setBulkError("");
    if (allocationMode !== "unassigned" && selectedEmpIds.length === 0) {
      setBulkError("Please select at least one employee for lead allocation.");
      return;
    }
    setUploadingBulk(true);
    setUploadProgress(0);
    setBulkResult(null);

    const CHUNK_SIZE = 1000;
    let batchId: string | undefined;
    let latestTotals = {
      totalRows: 0,
      insertedCount: 0,
      duplicateCount: 0,
      errorCount: 0,
    };

    try {
      for (let i = 0; i < parsedRows.length; i += CHUNK_SIZE) {
        const chunk = parsedRows.slice(i, i + CHUNK_SIZE);
        const isFinalChunk = i + CHUNK_SIZE >= parsedRows.length;
        const res = await api.post<{
          batchId: string;
          batchTotals: Omit<typeof latestTotals, "batchId">;
        }>("/api/candidates/bulk-upload", {
          batchId,
          batchName: bulkBatchName || "Bulk Import",
          fileName: bulkFileName || "leads.xlsx",
          monthKey: bulkMonthKey,
          allocationMode,
          targetEmployeeIds: selectedEmpIds,
          rows: chunk,
          isFinalChunk,
        });
        batchId = res.batchId;
        latestTotals = res.batchTotals;
        setUploadProgress(
          Math.min(100, Math.round(((i + chunk.length) / parsedRows.length) * 100))
        );
      }
      setBulkResult({
        batchId: batchId || "",
        ...latestTotals,
      });
      loadCandidates();
      loadBatches();
    } catch (err) {
      setBulkError(err instanceof Error ? err.message : "Bulk upload failed");
    } finally {
      setUploadingBulk(false);
    }
  };

  const deleteBatch = async (id: string) => {
    if (
      !confirm(
        "Rollback and delete this entire batch including all candidates uploaded in it?"
      )
    )
      return;
    await api.delete(`/api/candidates/batches/${id}`);
    loadBatches();
    loadCandidates();
  };

  const downloadSampleTemplate = () => {
    exportToCsv("leads_upload_template.csv", [
      {
        Name: "Rahul Sharma",
        Number: "9876543210",
        Location: "Delhi",
      },
      {
        Name: "Priya Verma",
        Number: "9811223344",
        Location: "Mumbai",
      },
    ]);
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

  return (
    <AppShell
      title="Candidates & Lead Pipeline"
      subtitle={`${totalCount.toLocaleString()} matching leads • Indexed for 60,000+ monthly records`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <>
              <button
                onClick={() => {
                  setBulkError("");
                  setBulkOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white hover:bg-[#EEF2FF] text-[#4C5CE5] text-xs font-semibold shadow-2xs transition cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Bulk Upload Excel
              </button>
              <button
                onClick={() => {
                  setBulkAssignBatchId(undefined);
                  setBulkAssignOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white hover:bg-[#EEF2FF] text-slate-800 text-xs font-semibold shadow-2xs transition cursor-pointer"
              >
                <Shuffle className="w-3.5 h-3.5 text-[#4C5CE5]" />
                Bulk Assign
              </button>
              <button
                onClick={() => setBulkDeleteOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white hover:bg-rose-50 text-rose-600 text-xs font-semibold shadow-2xs transition cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Bulk Delete
              </button>
            </>
          )}
          <button
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#4C5CE5] hover:bg-[#3e4ed6] text-white text-xs font-semibold shadow-sm shadow-[#4C5CE5]/25 transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Candidate
          </button>
        </div>
      }
    >
      {isAdmin && (
        <>
          {/* Pool Overview Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
            <button
              type="button"
              onClick={() => {
                setAssignedFilter("");
                setActiveTab("list");
                setPage(1);
              }}
              className={`text-left p-4 rounded-[22px] bg-white border transition cursor-pointer shadow-[0_2px_12px_rgba(20,27,45,0.03)] ${
                assignedFilter === "" && activeTab === "list"
                  ? "border-[#4C5CE5] ring-2 ring-[#4C5CE5]/15"
                  : "border-transparent hover:border-slate-200"
              }`}
            >
              <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
                <span>All CRM Leads</span>
                <Layers className="w-4 h-4 text-[#4C5CE5]" />
              </div>
              <p className="text-2xl font-bold text-[#141b2d] mt-1.5 tabular-nums">
                {poolStats.totalLeads.toLocaleString()}
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Click to view all records
              </p>
            </button>

            <div
              onClick={() => {
                setAssignedFilter("unassigned");
                setActiveTab("list");
                setPage(1);
              }}
              className={`text-left p-4 rounded-[22px] bg-white border transition cursor-pointer shadow-[0_2px_12px_rgba(20,27,45,0.03)] ${
                assignedFilter === "unassigned"
                  ? "border-amber-400 ring-2 ring-amber-400/20"
                  : "border-transparent hover:border-slate-200"
              }`}
            >
              <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
                <span>Unassigned Pool</span>
                <UserX className="w-4 h-4 text-amber-600" />
              </div>
              <div className="flex items-end justify-between gap-2 mt-1.5">
                <p className="text-2xl font-bold text-amber-600 tabular-nums">
                  {poolStats.unassignedCount.toLocaleString()}
                </p>
                {poolStats.unassignedCount > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setBulkAssignBatchId(undefined);
                      setBulkAssignOpen(true);
                    }}
                    className="px-2.5 py-1 rounded-full bg-amber-50 hover:bg-amber-100 text-amber-700 text-[11px] font-bold cursor-pointer"
                  >
                    Assign Pool →
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Ready for bulk allocation
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                setAssignedFilter("assigned");
                setActiveTab("list");
                setPage(1);
              }}
              className={`text-left p-4 rounded-[22px] bg-white border transition cursor-pointer shadow-[0_2px_12px_rgba(20,27,45,0.03)] ${
                assignedFilter === "assigned"
                  ? "border-emerald-500 ring-2 ring-emerald-500/15"
                  : "border-transparent hover:border-slate-200"
              }`}
            >
              <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
                <span>Assigned Leads</span>
                <UserCheck className="w-4 h-4 text-emerald-600" />
              </div>
              <p className="text-2xl font-bold text-emerald-600 mt-1.5 tabular-nums">
                {poolStats.assignedCount.toLocaleString()}
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Active with calling team
              </p>
            </button>

            <div className="p-4 rounded-[22px] bg-white border border-transparent shadow-[0_2px_12px_rgba(20,27,45,0.03)]">
              <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
                <span>Current Filter Match</span>
                <FileSpreadsheet className="w-4 h-4 text-indigo-500" />
              </div>
              <p className="text-2xl font-bold text-[#141b2d] mt-1.5 tabular-nums">
                {totalCount.toLocaleString()}
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Page {page} of {totalPages.toLocaleString()}
              </p>
            </div>
          </div>

          {/* Employee Distribution Chips */}
          {employeesWithCounts.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 mb-4">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mr-1">
                Team Allocation:
              </span>
              {employeesWithCounts.map((emp) => {
                const selected = assignedFilter === emp._id;
                return (
                  <button
                    key={emp._id}
                    type="button"
                    onClick={() => {
                      setAssignedFilter(selected ? "" : emp._id);
                      setActiveTab("list");
                      setPage(1);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition cursor-pointer ${
                      selected
                        ? "bg-[#4C5CE5] text-white shadow-xs"
                        : "bg-white text-slate-700 hover:bg-[#EEF2FF] shadow-2xs"
                    }`}
                  >
                    <span>{emp.name}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                        selected
                          ? "bg-white/20 text-white"
                          : "bg-slate-100 text-[#4C5CE5]"
                      }`}
                    >
                      {(emp.leadCount ?? 0).toLocaleString()}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* View Tabs */}
          <div className="inline-flex p-1 rounded-full bg-white mb-4 shadow-2xs">
            <button
              onClick={() => setActiveTab("list")}
              className={`px-4 py-2 rounded-full text-xs font-semibold transition cursor-pointer ${
                activeTab === "list"
                  ? "bg-[#E8ECFD] text-[#4C5CE5]"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Candidate Directory
            </button>
            <button
              onClick={() => setActiveTab("batches")}
              className={`px-4 py-2 rounded-full text-xs font-semibold transition cursor-pointer ${
                activeTab === "batches"
                  ? "bg-[#E8ECFD] text-[#4C5CE5]"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Bulk Upload Batches ({batchOptions.length})
            </button>
          </div>
        </>
      )}

      {activeTab === "list" ? (
        <>
          {/* Filter Bar */}
          <SurfaceCard className="p-4 mb-5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <div className="relative lg:col-span-2">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search name, mobile number, location..."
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
                {STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>

              {isAdmin && (
                <select
                  value={assignedFilter}
                  onChange={(e) => {
                    setAssignedFilter(e.target.value);
                    setPage(1);
                  }}
                  className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-slate-50/50 focus:bg-white"
                >
                  <option value="">All Assignment States</option>
                  <option value="unassigned">Unassigned Leads Only</option>
                  <option value="assigned">Assigned Leads Only</option>
                  {employees.map((emp) => (
                    <option key={emp._id} value={emp._id}>
                      {emp.name} ({emp.employeeCode})
                    </option>
                  ))}
                </select>
              )}

              {isAdmin && (
                <select
                  value={batchFilter}
                  onChange={(e) => {
                    setBatchFilter(e.target.value);
                    setPage(1);
                  }}
                  className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-slate-50/50 focus:bg-white"
                >
                  <option value="">All Excel Batches</option>
                  {batchOptions.map((b) => (
                    <option key={b._id} value={b._id}>
                      {b.batchName} ({b.insertedCount.toLocaleString()})
                    </option>
                  ))}
                </select>
              )}

              <select
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value);
                  setPage(1);
                }}
                className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-slate-50/50 focus:bg-white"
              >
                <option value="updated">Sort: Recently Updated</option>
                <option value="newest">Sort: Newest Uploaded</option>
                <option value="oldest">Sort: Oldest Uploaded</option>
                <option value="name">Sort: Name (A-Z)</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="month"
                  title="Filter by Month"
                  value={monthFilter}
                  onChange={(e) => {
                    setMonthFilter(e.target.value);
                    setPage(1);
                  }}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs bg-slate-50/50 focus:bg-white"
                />
                <input
                  type="date"
                  title="Filter by Exact Date"
                  value={dateFilter}
                  onChange={(e) => {
                    setDateFilter(e.target.value);
                    setPage(1);
                  }}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs bg-slate-50/50 focus:bg-white"
                />
                {hasAnyFilter && (
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset Filters
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span>Rows per page:</span>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                  <option value={250}>250</option>
                </select>
              </div>
            </div>
          </SurfaceCard>

          <SurfaceCard className="overflow-hidden">
            {isAdmin && selectedCandidateIds.length > 0 && (
              <div className="px-5 py-2.5 bg-[#EEF2FF] border-b border-indigo-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-[#4C5CE5]">
                  {selectedCandidateIds.length} lead(s) selected on this page
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setBulkAssignBatchId(undefined);
                      setBulkAssignOpen(true);
                    }}
                    className="px-3 py-1 rounded-full bg-[#4C5CE5] text-white font-semibold cursor-pointer"
                  >
                    Assign Selected
                  </button>
                  <button
                    type="button"
                    onClick={() => setBulkDeleteOpen(true)}
                    className="px-3 py-1 rounded-full bg-[#D93025] text-white font-semibold cursor-pointer"
                  >
                    Delete Selected
                  </button>
                </div>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50/90 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200/80">
                  <tr>
                    {isAdmin && (
                      <th className="py-3.5 pl-5 pr-2 w-8">
                        <input
                          type="checkbox"
                          checked={
                            candidates.length > 0 &&
                            selectedCandidateIds.length === candidates.length
                          }
                          onChange={(e) =>
                            setSelectedCandidateIds(
                              e.target.checked
                                ? candidates.map((c) => c._id)
                                : []
                            )
                          }
                        />
                      </th>
                    )}
                    <th className="py-3.5 px-5">Candidate</th>
                    <th className="py-3.5 px-4">Number & Location</th>
                    <th className="py-3.5 px-4">Product & Value</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-4">Assigned Owner</th>
                    <th className="py-3.5 px-4">Activity</th>
                    <th className="py-3.5 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td
                        colSpan={isAdmin ? 8 : 7}
                        className="py-12 text-center text-slate-400 text-xs"
                      >
                        Loading candidate directory...
                      </td>
                    </tr>
                  ) : candidates.length === 0 ? (
                    <tr>
                      <td colSpan={isAdmin ? 8 : 7}>
                        <EmptyState
                          icon={Users}
                          title="No candidates found"
                          description="Add a new candidate or import Name, Number & Location leads via Excel/CSV bulk upload."
                          action={
                            <button
                              onClick={openCreateModal}
                              className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold cursor-pointer"
                            >
                              + Add Candidate
                            </button>
                          }
                        />
                      </td>
                    </tr>
                  ) : (
                    candidates.map((c) => (
                      <tr key={c._id} className="hover:bg-indigo-50/30 transition">
                        {isAdmin && (
                          <td className="py-3.5 pl-5 pr-2">
                            <input
                              type="checkbox"
                              checked={selectedCandidateIds.includes(c._id)}
                              onChange={(e) =>
                                setSelectedCandidateIds((prev) =>
                                  e.target.checked
                                    ? [...prev, c._id]
                                    : prev.filter((id) => id !== c._id)
                                )
                              }
                            />
                          </td>
                        )}
                        <td className="py-3.5 px-5">
                          <div className="flex items-center gap-3">
                            <AvatarInitials name={c.name} size="md" />
                            <div>
                              <Link
                                href={`/candidates/${c._id}`}
                                className="font-bold text-slate-900 hover:text-indigo-600 transition"
                              >
                                {c.name}
                              </Link>
                              <p className="text-[11px] text-slate-400">
                                {c.monthKey} • {c.source || "CRM"}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-mono text-xs font-bold text-slate-800">
                            {c.phone}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {c.city || "Location pending"}
                          </p>
                        </td>
                        <td className="py-3.5 px-4">
                          {c.productType || (c.requestedAmount || 0) > 0 ? (
                            <>
                              <p className="text-xs font-semibold text-slate-800">
                                {c.productType || "Discussed"}
                              </p>
                              <p className="text-xs text-slate-500 tabular-nums">
                                {formatCurrencyINR(c.requestedAmount || 0)}
                              </p>
                            </>
                          ) : (
                            <>
                              <p className="text-xs font-medium text-slate-400">
                                Pending Discussion
                              </p>
                              <p className="text-[11px] text-slate-400">
                                To be filled on call
                              </p>
                            </>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          <StatusBadge status={c.status} />
                        </td>
                        <td className="py-3.5 px-4 text-xs">
                          {c.assignedTo ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 font-semibold">
                              {c.assignedTo.name}
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-amber-50 text-amber-700 font-semibold border border-amber-200/70">
                              Unassigned
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-600">
                          <p className="font-semibold tabular-nums">
                            {c.totalCalls || 0} calls
                          </p>
                          {c.nextFollowUpAt && (
                            <p className="text-[11px] text-indigo-600 font-medium">
                              {formatDateTime(c.nextFollowUpAt)}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-5">
                          <div className="flex items-center justify-end gap-1.5">
                            <a
                              href={`tel:${c.phone}`}
                              title="Dial Phone"
                              className="p-2 rounded-xl bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition"
                            >
                              <Phone className="w-3.5 h-3.5" />
                            </a>
                            <button
                              onClick={() => {
                                setCallTarget(c);
                                setCallForm({
                                  callStatus: "Received",
                                  durationSeconds: "60",
                                  remarks: "",
                                  followUpDate: "",
                                  followUpNotes: "",
                                });
                              }}
                              title="Log Call & Follow-up"
                              className="p-2 rounded-xl bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition cursor-pointer"
                            >
                              <PhoneCall className="w-3.5 h-3.5" />
                            </button>
                            <Link
                              href={`/candidates/${c._id}`}
                              title="View 360° Details"
                              className="p-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 transition"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </Link>
                            <button
                              onClick={() => openEditModal(c)}
                              title="Edit"
                              className="p-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 transition cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            {isAdmin && (
                              <button
                                onClick={() => deleteCandidate(c._id)}
                                title="Delete"
                                className="p-2 rounded-xl bg-rose-50 text-rose-600 hover:bg-rose-100 transition cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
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
                of <strong>{totalCount.toLocaleString()}</strong> leads (Page{" "}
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
        </>
      ) : (
        <SurfaceCard className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-3.5 px-5">Batch / File</th>
                <th className="py-3.5 px-4">Month</th>
                <th className="py-3.5 px-4">Total</th>
                <th className="py-3.5 px-4">Inserted</th>
                <th className="py-3.5 px-4">Duplicates</th>
                <th className="py-3.5 px-4">Errors</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {batches.length === 0 ? (
                <tr>
                  <td colSpan={8}>
                    <EmptyState
                      icon={FileSpreadsheet}
                      title="No upload batches yet"
                      description="Use Bulk Upload Excel to import up to 10,000+ rows per batch."
                    />
                  </td>
                </tr>
              ) : (
                batches.map((b) => (
                  <tr key={b._id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-5">
                      <p className="font-bold text-slate-900">{b.batchName}</p>
                      <p className="text-xs text-slate-400">
                        {b.fileName} • {formatDateTime(b.createdAt)}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-xs font-mono">{b.monthKey}</td>
                    <td className="py-3.5 px-4 font-bold tabular-nums">
                      {b.totalRows.toLocaleString()}
                    </td>
                    <td className="py-3.5 px-4 text-emerald-600 font-bold tabular-nums">
                      {b.insertedCount.toLocaleString()}
                    </td>
                    <td className="py-3.5 px-4 text-amber-600 font-bold tabular-nums">
                      {b.duplicateCount.toLocaleString()}
                    </td>
                    <td className="py-3.5 px-4 text-rose-600 font-bold tabular-nums">
                      {b.errorCount.toLocaleString()}
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusBadge status={b.status} />
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          onClick={() => {
                            setBulkAssignBatchId(b._id);
                            setBulkAssignOpen(true);
                          }}
                          className="px-3 py-1.5 rounded-xl bg-[#EEF2FF] text-[#4C5CE5] hover:bg-indigo-100 text-xs font-bold cursor-pointer"
                        >
                          Assign Batch
                        </button>
                        {(b.importErrors?.length ?? 0) > 0 && (
                          <button
                            onClick={() => setErrorBatch(b)}
                            className="px-3 py-1.5 rounded-xl bg-amber-50 text-amber-700 hover:bg-amber-100 text-xs font-bold cursor-pointer"
                          >
                            Errors ({b.importErrors?.length})
                          </button>
                        )}
                        <button
                          onClick={() => deleteBatch(b._id)}
                          className="px-3 py-1.5 rounded-xl bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-bold cursor-pointer"
                        >
                          Delete Batch
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </SurfaceCard>
      )}

      {/* Add / Edit Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? "Edit Candidate" : "Add New Candidate"}
      >
        {formError && (
          <div className="mb-3 p-3 rounded-xl bg-[#FDECEC] text-[#D93025] text-xs font-semibold">
            {formError}
          </div>
        )}
        <form onSubmit={saveCandidate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Full Name *
              </label>
              <input
                required
                value={formState.name}
                onChange={(e) =>
                  setFormState({ ...formState, name: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Mobile Number *
              </label>
              <input
                required
                value={formState.phone}
                onChange={(e) =>
                  setFormState({ ...formState, phone: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Location / City
              </label>
              <input
                value={formState.city}
                onChange={(e) =>
                  setFormState({ ...formState, city: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Email (Optional)
              </label>
              <input
                type="email"
                value={formState.email}
                onChange={(e) =>
                  setFormState({ ...formState, email: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Product / Loan Type
              </label>
              <input
                value={formState.productType}
                onChange={(e) =>
                  setFormState({ ...formState, productType: e.target.value })
                }
                placeholder="Filled after employee discussion"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Requested Amount (INR)
              </label>
              <input
                type="number"
                value={formState.requestedAmount}
                onChange={(e) =>
                  setFormState({
                    ...formState,
                    requestedAmount: e.target.value,
                  })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Status
              </label>
              <select
                value={formState.status}
                onChange={(e) =>
                  setFormState({ ...formState, status: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
              >
                {STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
            {isAdmin && (
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Assign To Employee
                </label>
                <select
                  value={formState.assignedTo}
                  onChange={(e) =>
                    setFormState({ ...formState, assignedTo: e.target.value })
                  }
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
                >
                  <option value="">Unassigned</option>
                  {employees.map((emp) => (
                    <option key={emp._id} value={emp._id}>
                      {emp.name} ({emp.employeeCode})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Notes
            </label>
            <textarea
              rows={2}
              value={formState.notes}
              onChange={(e) =>
                setFormState({ ...formState, notes: e.target.value })
              }
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700"
            >
              {editing ? "Update Candidate" : "Create Candidate"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Quick Call Log Modal */}
      <Modal
        open={Boolean(callTarget)}
        onClose={() => setCallTarget(null)}
        title={`Log Call — ${callTarget?.name || ""}`}
        subtitle={callTarget?.phone}
      >
        {callError && (
          <div className="mb-3 p-3 rounded-xl bg-[#FDECEC] text-[#D93025] text-xs font-semibold">
            {callError}
          </div>
        )}
        <form onSubmit={submitQuickCall} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Call Status *
              </label>
              <select
                value={callForm.callStatus}
                onChange={(e) =>
                  setCallForm({ ...callForm, callStatus: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
              >
                {CALL_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Duration (Seconds)
              </label>
              <input
                type="number"
                min={0}
                value={callForm.durationSeconds}
                onChange={(e) =>
                  setCallForm({ ...callForm, durationSeconds: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Call Remarks / Conversation Details
            </label>
            <textarea
              rows={3}
              value={callForm.remarks}
              onChange={(e) =>
                setCallForm({ ...callForm, remarks: e.target.value })
              }
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              placeholder="Summary of candidate conversation..."
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Schedule Follow-up
              </label>
              <input
                type="datetime-local"
                value={callForm.followUpDate}
                onChange={(e) =>
                  setCallForm({ ...callForm, followUpDate: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Follow-up Note
              </label>
              <input
                value={callForm.followUpNotes}
                onChange={(e) =>
                  setCallForm({ ...callForm, followUpNotes: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
                placeholder="e.g. Share documents on WhatsApp"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCallTarget(null)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700"
            >
              Save Call Log
            </button>
          </div>
        </form>
      </Modal>

      {/* Minimal 3-Field Bulk Upload Modal */}
      <Modal
        open={bulkOpen}
        onClose={() => !uploadingBulk && setBulkOpen(false)}
        title="Bulk Upload Leads (3 Fields: Name, Number, Location)"
        subtitle="Upload 2,000–10,000+ leads in seconds; Product & Loan details are updated by employees after calling"
        maxWidthClass="max-w-2xl"
      >
        {bulkError && (
          <div className="mb-3 p-3 rounded-xl bg-[#FDECEC] text-[#D93025] text-xs font-semibold">
            {bulkError}
          </div>
        )}
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#EEF2FF]/70 border border-indigo-100 rounded-xl p-3">
            <div className="flex items-center gap-2 text-xs text-slate-700">
              <FileSpreadsheet className="w-4 h-4 text-[#4C5CE5] shrink-0" />
              <span>
                Excel/CSV Columns: <strong>Name</strong>,{" "}
                <strong>Number</strong>, <strong>Location</strong>
              </span>
            </div>
            <button
              type="button"
              onClick={downloadSampleTemplate}
              className="inline-flex items-center gap-1 text-xs font-bold text-[#4C5CE5] hover:underline cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download 3-Column CSV Template
            </button>
          </div>

          <label className="flex flex-col items-center justify-center p-6 rounded-2xl border-2 border-dashed border-indigo-200 bg-indigo-50/30 hover:bg-indigo-50/60 transition cursor-pointer text-center">
            <CloudUpload className="w-8 h-8 text-[#4C5CE5] mb-2" />
            <span className="text-sm font-bold text-slate-800">
              {bulkFileName || "Click to choose .xlsx, .xls or .csv file"}
            </span>
            <span className="text-xs text-slate-500 mt-0.5">
              1,000-row chunked import • Instant duplicate number check
            </span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleExcelFile}
              className="hidden"
            />
          </label>

          {parsedRows.length > 0 && (
            <div className="rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                <span className="font-bold text-slate-800">
                  Preview ({parsedRows.length.toLocaleString()} rows parsed)
                </span>
                <span className="text-slate-500">Showing first 5 rows</span>
              </div>
              <table className="w-full text-xs text-left">
                <thead className="bg-white text-[10px] uppercase text-slate-400 border-b border-slate-100">
                  <tr>
                    <th className="py-2 px-3">Row</th>
                    <th className="py-2 px-3">Name</th>
                    <th className="py-2 px-3">Number</th>
                    <th className="py-2 px-3">Location</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {parsedRows.slice(0, 5).map((r, i) => (
                    <tr key={i}>
                      <td className="py-1.5 px-3 text-slate-400">
                        {String(r.rowNumber || i + 2)}
                      </td>
                      <td className="py-1.5 px-3 font-semibold text-slate-800">
                        {String(r.name || "—")}
                      </td>
                      <td className="py-1.5 px-3 font-mono text-slate-700">
                        {String(r.phone || "—")}
                      </td>
                      <td className="py-1.5 px-3 text-slate-600">
                        {String(r.city || "—")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Batch Name
              </label>
              <input
                value={bulkBatchName}
                onChange={(e) => setBulkBatchName(e.target.value)}
                placeholder="e.g. Dec 10k Leads Batch"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Month Key
              </label>
              <input
                type="month"
                value={bulkMonthKey}
                onChange={(e) => setBulkMonthKey(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Initial Assignment Option
            </label>
            <select
              value={allocationMode}
              onChange={(e) =>
                setAllocationMode(
                  e.target.value as "unassigned" | "round_robin" | "specific_employee"
                )
              }
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
            >
              <option value="unassigned">
                Keep in Unassigned Pool (Assign Equally or by Custom Count Next)
              </option>
              <option value="round_robin">
                Auto-Split Equally Across Selected Employees Now
              </option>
              <option value="specific_employee">
                Assign Entire File to Single Employee
              </option>
            </select>
          </div>

          {allocationMode !== "unassigned" && (
            <div className="border border-slate-200 rounded-xl p-3 max-h-40 overflow-y-auto space-y-1.5">
              <p className="text-xs font-bold text-slate-600 mb-1">
                Select Employee(s):
              </p>
              {employees
                .filter((e) => e.isActive)
                .map((emp) => (
                  <label
                    key={emp._id}
                    className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={selectedEmpIds.includes(emp._id)}
                      onChange={(e) => {
                        if (allocationMode === "specific_employee") {
                          setSelectedEmpIds(e.target.checked ? [emp._id] : []);
                        } else {
                          setSelectedEmpIds((prev) =>
                            e.target.checked
                              ? [...prev, emp._id]
                              : prev.filter((id) => id !== emp._id)
                          );
                        }
                      }}
                    />
                    <span>
                      {emp.name} ({emp.employeeCode})
                    </span>
                  </label>
                ))}
            </div>
          )}

          {(uploadingBulk || uploadProgress > 0) && (
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-bold text-slate-600">
                <span>Uploading Chunks</span>
                <span>{uploadProgress}%</span>
              </div>
              <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#4C5CE5] to-indigo-500 transition-all"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          {bulkResult && (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-2">
              <p className="font-bold text-sm">Import Completed</p>
              <p>
                Processed: {bulkResult.totalRows.toLocaleString()} • Inserted:{" "}
                <strong className="text-emerald-700">
                  {bulkResult.insertedCount.toLocaleString()}
                </strong>{" "}
                • Duplicates:{" "}
                <strong className="text-amber-700">
                  {bulkResult.duplicateCount.toLocaleString()}
                </strong>{" "}
                • Errors:{" "}
                <strong className="text-rose-700">
                  {bulkResult.errorCount.toLocaleString()}
                </strong>
              </p>
              {allocationMode === "unassigned" && bulkResult.insertedCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const bId = bulkResult.batchId;
                    setBulkOpen(false);
                    setBulkAssignBatchId(bId || undefined);
                    setBulkAssignOpen(true);
                  }}
                  className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#4C5CE5] text-white text-xs font-bold cursor-pointer"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  Assign These {bulkResult.insertedCount.toLocaleString()} Leads to
                  Employees Now →
                </button>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={uploadingBulk}
              onClick={() => setBulkOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-semibold"
            >
              Close
            </button>
            <button
              type="button"
              disabled={uploadingBulk || parsedRows.length === 0}
              onClick={runChunkedUpload}
              className="px-5 py-2 rounded-xl bg-[#4C5CE5] hover:bg-[#3e4ed6] disabled:opacity-50 text-white text-sm font-bold cursor-pointer"
            >
              {uploadingBulk ? "Importing..." : "Start Bulk Import"}
            </button>
          </div>
        </div>
      </Modal>

      {/* Bulk Assign Modal */}
      {isAdmin && (
        <BulkAssignModal
          open={bulkAssignOpen}
          onClose={() => {
            setBulkAssignOpen(false);
            setBulkAssignBatchId(undefined);
          }}
          onSuccess={() => {
            loadCandidates();
            loadBatches();
          }}
          employees={employeesWithCounts}
          batches={batchOptions}
          selectedCandidateIds={selectedCandidateIds}
          unassignedCount={poolStats.unassignedCount}
          filteredTotal={totalCount}
          activeFilter={activeFilterSnapshot}
          initialBatchId={bulkAssignBatchId}
        />
      )}

      {/* Bulk Delete Modal */}
      {isAdmin && (
        <BulkDeleteModal
          open={bulkDeleteOpen}
          onClose={() => setBulkDeleteOpen(false)}
          onSuccess={() => {
            loadCandidates();
            loadBatches();
          }}
          selectedCandidateIds={selectedCandidateIds}
          filteredTotal={totalCount}
          unassignedCount={poolStats.unassignedCount}
          batches={batchOptions}
          activeFilter={activeFilterSnapshot}
        />
      )}

      {/* Import Error Report Modal */}
      <Modal
        open={Boolean(errorBatch)}
        onClose={() => setErrorBatch(null)}
        title={`Import Errors — ${errorBatch?.batchName || ""}`}
        subtitle={`${errorBatch?.importErrors?.length || 0} skipped/duplicate rows`}
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              onClick={() => {
                if (!errorBatch?.importErrors?.length) return;
                exportToCsv(
                  `${errorBatch.batchName}-errors.csv`,
                  errorBatch.importErrors.map((e) => ({
                    RowNumber: e.rowNumber,
                    Name: e.name || "",
                    Phone: e.phone || "",
                    Reason: e.reason,
                  }))
                );
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#4C5CE5] text-white text-xs font-semibold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download Error CSV
            </button>
          </div>
          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-2xl">
            {(errorBatch?.importErrors || []).map((err, i) => (
              <div key={i} className="p-3 text-xs flex justify-between gap-3">
                <div>
                  <span className="font-bold text-slate-900">
                    Row #{err.rowNumber}: {err.name || "—"}
                  </span>{" "}
                  <span className="font-mono text-slate-500">
                    ({err.phone || "No phone"})
                  </span>
                </div>
                <span className="text-[#D93025] font-semibold">
                  {err.reason}
                </span>
              </div>
            ))}
          </div>
        </div>
      </Modal>
    </AppShell>
  );
}
