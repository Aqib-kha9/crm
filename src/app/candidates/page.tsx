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
  const [queueFilter, setQueueFilter] = useState<
    "all" | "untouched" | "not_taking" | "follow_ups" | "interested"
  >("all");
  const [statusFilter, setStatusFilter] = useState("");
  const [assignedFilter, setAssignedFilter] = useState("");
  const [batchFilter, setBatchFilter] = useState("");
  const [monthFilter, setMonthFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [datePreset, setDatePreset] = useState("all");
  const [sortBy, setSortBy] = useState("updated");
  const [showMoreFilters, setShowMoreFilters] = useState(false);

  const [queueSummary, setQueueSummary] = useState({
    all: 0,
    untouched: 0,
    notTaking: 0,
    followUps: 0,
    interested: 0,
    calledTotal: 0,
    workedToday: 0,
  });

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [jumpPageInput, setJumpPageInput] = useState("");
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  // Sync URL query params (?assignedTo=...&status=...) on initial load
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const a = sp.get("assignedTo");
    const s = sp.get("status");
    const q = sp.get("queue");
    if (a) setAssignedFilter(a);
    if (s) setStatusFilter(s);
    if (
      q &&
      ["all", "untouched", "not_taking", "follow_ups", "interested"].includes(q)
    ) {
      setQueueFilter(q as typeof queueFilter);
    }
  }, []);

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
    productType: "",
    requestedAmount: "",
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
  const [excelColumns, setExcelColumns] = useState<
    Array<{ index: number; label: string }>
  >([]);
  const [excelDataRows, setExcelDataRows] = useState<
    Array<{ rowNumber: number; cells: string[] }>
  >([]);
  const [nameColIdx, setNameColIdx] = useState<number>(0);
  const [phoneColIdx, setPhoneColIdx] = useState<number>(1);
  const [cityColIdx, setCityColIdx] = useState<number>(2);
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
        includeCounts: "true",
      });
      if (search) qs.set("search", search);
      if (statusFilter) {
        qs.set("status", statusFilter);
      } else if (queueFilter !== "all") {
        qs.set("queue", queueFilter);
      }
      if (assignedFilter) qs.set("assignedTo", assignedFilter);
      if (batchFilter) qs.set("uploadBatchId", batchFilter);
      if (monthFilter) qs.set("monthKey", monthFilter);
      if (dateFilter) {
        qs.set("dateKey", dateFilter);
      } else if (datePreset !== "all") {
        qs.set("datePreset", datePreset);
      }

      const res = await api.get<{
        candidates: CandidateRow[];
        pagination: { total: number; totalPages: number };
        employees: EmployeeOption[];
        poolStats?: {
          totalLeads: number;
          unassignedCount: number;
          assignedCount: number;
        };
        queueSummary?: {
          all: number;
          untouched: number;
          notTaking: number;
          followUps: number;
          interested: number;
          calledTotal: number;
          workedToday: number;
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
      if (res.queueSummary) setQueueSummary(res.queueSummary);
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
    queueFilter,
    statusFilter,
    assignedFilter,
    batchFilter,
    monthFilter,
    dateFilter,
    datePreset,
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
      queueFilter !== "all" ||
      statusFilter ||
      assignedFilter ||
      batchFilter ||
      monthFilter ||
      dateFilter ||
      datePreset !== "all"
  );

  const resetAllFilters = () => {
    setSearchInput("");
    setSearch("");
    setQueueFilter("all");
    setStatusFilter("");
    setAssignedFilter("");
    setBatchFilter("");
    setMonthFilter("");
    setDateFilter("");
    setDatePreset("all");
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
      const parsedVal = Number(
        String(callForm.requestedAmount || "").replace(/[^0-9.]/g, "")
      );
      await api.post("/api/calls", {
        candidateId: callTarget._id,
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
        followUpNotes: callForm.followUpNotes,
        source: "dialer",
      });
      setCallTarget(null);
      loadCandidates();
    } catch (err) {
      setCallError(err instanceof Error ? err.message : "Failed to log call");
    }
  };

  const mappedRows = useMemo(() => {
    return excelDataRows.map((row) => ({
      rowNumber: row.rowNumber,
      name: (row.cells[nameColIdx] || "").trim(),
      phone: (row.cells[phoneColIdx] || "").trim(),
      city: cityColIdx >= 0 ? (row.cells[cityColIdx] || "").trim() : "",
      source: "Excel Upload",
    }));
  }, [excelDataRows, nameColIdx, phoneColIdx, cityColIdx]);

  const validMappedCount = useMemo(() => {
    return mappedRows.filter((r) => {
      const digits = r.phone.replace(/\D/g, "");
      return r.name.length > 0 && digits.length >= 10;
    }).length;
  }, [mappedRows]);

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
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(firstSheet, {
        header: 1,
        raw: false,
        defval: "",
      });

      const nonEmptyRows: Array<{ origRowNum: number; cells: string[] }> = [];
      matrix.forEach((rawRow, idx) => {
        const cells = (rawRow || []).map((c) => String(c ?? "").trim());
        const nonEmptyCount = cells.filter((c) => c.length > 0).length;
        if (nonEmptyCount > 0) {
          nonEmptyRows.push({ origRowNum: idx + 1, cells });
        }
      });

      if (nonEmptyRows.length === 0) {
        setBulkError("Uploaded file appears to be empty.");
        setExcelColumns([]);
        setExcelDataRows([]);
        return;
      }

      // Find the header row (first row with >=2 non-empty cells that isn't a pure data row with 10-digit phone)
      let headerPos = 0;
      for (let i = 0; i < Math.min(5, nonEmptyRows.length); i++) {
        if (nonEmptyRows[i].cells.filter((c) => c.length > 0).length >= 2) {
          headerPos = i;
          break;
        }
      }

      const firstCandidateRow = nonEmptyRows[headerPos].cells;
      const looksLikePhoneInHeader = firstCandidateRow.some((cell) => {
        const d = cell.replace(/\D/g, "");
        return d.length >= 10 && d.length <= 13;
      });

      const maxCols = Math.max(...nonEmptyRows.map((r) => r.cells.length));
      const dataStart = looksLikePhoneInHeader ? headerPos : headerPos + 1;
      const cols = Array.from({ length: maxCols }, (_, idx) => ({
        index: idx,
        label: looksLikePhoneInHeader
          ? `Column ${idx + 1}`
          : firstCandidateRow[idx] || `Column ${idx + 1}`,
      }));

      const dataRows = nonEmptyRows.slice(dataStart).map((r) => ({
        rowNumber: r.origRowNum,
        cells: r.cells,
      }));

      // Smart column auto-detection (header name + content fallback)
      const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
      let detectedName = -1;
      let detectedPhone = -1;
      let detectedCity = -1;

      if (!looksLikePhoneInHeader) {
        cols.forEach((c) => {
          const k = norm(c.label);
          if (
            detectedName === -1 &&
            [
              "name",
              "fullname",
              "candidatename",
              "customername",
              "clientname",
              "leadname",
              "candidate",
              "customer",
              "client",
              "applicant",
              "applicantname",
              "partyname",
              "fname",
              "person",
            ].includes(k)
          ) {
            detectedName = c.index;
          }
          if (
            detectedPhone === -1 &&
            [
              "number",
              "phone",
              "mobile",
              "mobilenumber",
              "mobileno",
              "phonenumber",
              "phoneno",
              "contact",
              "contactno",
              "contactnumber",
              "mob",
              "ph",
              "phno",
              "tel",
              "cell",
              "whatsapp",
              "whatsappno",
            ].includes(k)
          ) {
            detectedPhone = c.index;
          }
          if (
            detectedCity === -1 &&
            [
              "location",
              "city",
              "address",
              "area",
              "place",
              "state",
              "town",
              "district",
              "region",
              "zone",
              "branch",
            ].includes(k)
          ) {
            detectedCity = c.index;
          }
        });
      }

      // Content fallback: detect phone column by scanning first 20 rows for 10-digit numbers
      if (detectedPhone === -1 && dataRows.length > 0) {
        const sample = dataRows.slice(0, 20);
        let bestScore = 0;
        for (let ci = 0; ci < maxCols; ci++) {
          const score = sample.filter((r) => {
            const d = (r.cells[ci] || "").replace(/\D/g, "");
            return d.length >= 10 && d.length <= 13;
          }).length;
          if (score > bestScore) {
            bestScore = score;
            detectedPhone = ci;
          }
        }
      }
      if (detectedName === -1) {
        detectedName =
          cols.find((c) => c.index !== detectedPhone && c.index !== detectedCity)
            ?.index ?? 0;
      }
      if (detectedPhone === -1) {
        detectedPhone = cols.length > 1 ? 1 : 0;
      }
      if (detectedCity === -1) {
        detectedCity =
          cols.find((c) => c.index !== detectedName && c.index !== detectedPhone)
            ?.index ?? -1;
      }

      setExcelColumns(cols);
      setExcelDataRows(dataRows);
      setNameColIdx(detectedName);
      setPhoneColIdx(detectedPhone);
      setCityColIdx(detectedCity);
      setBulkResult(null);
      setUploadProgress(0);
    } catch (err) {
      setBulkError(
        err instanceof Error ? err.message : "Could not parse Excel/CSV file"
      );
    }
  };

  const runChunkedUpload = async () => {
    if (!mappedRows.length) return;
    setBulkError("");
    if (validMappedCount === 0) {
      setBulkError(
        "No valid rows found with the current Name/Number column mapping. Please adjust the column dropdowns above."
      );
      return;
    }
    if (allocationMode !== "unassigned" && selectedEmpIds.length === 0) {
      setBulkError("Please select at least one employee for lead allocation.");
      return;
    }
    setUploadingBulk(true);
    setUploadProgress(0);
    setBulkResult(null);

    const CHUNK_SIZE = 500;
    let batchId: string | undefined;
    let latestTotals = {
      totalRows: 0,
      insertedCount: 0,
      duplicateCount: 0,
      errorCount: 0,
    };

    try {
      for (let i = 0; i < mappedRows.length; i += CHUNK_SIZE) {
        const chunk = mappedRows.slice(i, i + CHUNK_SIZE);
        const isFinalChunk = i + CHUNK_SIZE >= mappedRows.length;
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
          Math.min(100, Math.round(((i + chunk.length) / mappedRows.length) * 100))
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

  const cleanupFailedBatches = async () => {
    if (!confirm("Remove all empty/failed batches (with 0 leads)?")) return;
    await api.delete("/api/candidates/batches");
    loadBatches();
    loadCandidates();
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
          {/* Smart Queue Tabs (2k/day Calling Workflow) */}
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "all", label: "All Leads", count: queueSummary.all },
                  {
                    id: "untouched",
                    label: "Pending (New)",
                    count: queueSummary.untouched,
                  },
                  {
                    id: "not_taking",
                    label: "Not Taking Calls",
                    count: queueSummary.notTaking,
                  },
                  {
                    id: "follow_ups",
                    label: "Callbacks",
                    count: queueSummary.followUps,
                  },
                  {
                    id: "interested",
                    label: "Interested / Files",
                    count: queueSummary.interested,
                  },
                ] as const
              ).map((q) => {
                const active = !statusFilter && queueFilter === q.id;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      setStatusFilter("");
                      setQueueFilter(q.id);
                      if (q.id === "untouched") setSortBy("untouched_first");
                      setPage(1);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-bold transition cursor-pointer ${
                      active
                        ? "bg-[#4C5CE5] text-white shadow-xs"
                        : "bg-white text-slate-600 hover:bg-[#EEF2FF] shadow-2xs"
                    }`}
                  >
                    <span>{q.label}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] tabular-nums ${
                        active
                          ? "bg-white/20 text-white"
                          : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {q.count.toLocaleString()}
                    </span>
                  </button>
                );
              })}
            </div>

            {!isAdmin && (
              <div className="px-3.5 py-1.5 rounded-full bg-white shadow-2xs text-xs font-semibold text-slate-600">
                Called Today:{" "}
                <strong className="text-emerald-700">
                  {queueSummary.workedToday.toLocaleString()}
                </strong>{" "}
                • Pending:{" "}
                <strong className="text-[#4C5CE5]">
                  {queueSummary.untouched.toLocaleString()}
                </strong>
              </div>
            )}
          </div>

          {/* Clean Primary Filter Bar */}
          <SurfaceCard className="p-4 mb-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-56">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search name, mobile number, city..."
                  className="w-full pl-10 pr-8 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#4C5CE5]/25 transition"
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput("");
                      setSearch("");
                      setPage(1);
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    ×
                  </button>
                )}
              </div>

              {isAdmin && (
                <select
                  value={assignedFilter}
                  onChange={(e) => {
                    setAssignedFilter(e.target.value);
                    setPage(1);
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-slate-50/70 text-slate-700"
                >
                  <option value="">All Owners</option>
                  <option value="unassigned">Unassigned Pool</option>
                  <option value="assigned">Assigned Only</option>
                  {employees.map((emp) => (
                    <option key={emp._id} value={emp._id}>
                      {emp.name} ({emp.employeeCode})
                    </option>
                  ))}
                </select>
              )}

              <select
                value={datePreset}
                onChange={(e) => {
                  setDatePreset(e.target.value);
                  setDateFilter("");
                  setMonthFilter("");
                  setPage(1);
                }}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-slate-50/70 text-slate-700"
              >
                <option value="all">All Dates</option>
                <option value="today">Today</option>
                <option value="yesterday">Yesterday</option>
                <option value="7d">Last 7 Days</option>
                <option value="month">This Month</option>
              </select>

              <select
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value);
                  setPage(1);
                }}
                className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-slate-50/70 text-slate-700"
              >
                <option value="updated">Sort: Recently Updated</option>
                <option value="untouched_first">Sort: Untouched First</option>
                <option value="newest">Sort: Newest Added</option>
                <option value="oldest">Sort: Oldest Added</option>
                <option value="most_calls">Sort: Most Calls</option>
                <option value="name">Sort: Name (A-Z)</option>
              </select>

              <button
                type="button"
                onClick={() => setShowMoreFilters((v) => !v)}
                className={`px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer transition ${
                  showMoreFilters || statusFilter || batchFilter || monthFilter || dateFilter
                    ? "bg-[#EEF2FF] border-indigo-200 text-[#4C5CE5]"
                    : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                }`}
              >
                {showMoreFilters ? "Hide Extra Filters" : "More Filters"}
              </button>

              <button
                type="button"
                disabled={candidates.length === 0}
                onClick={() =>
                  exportToCsv(
                    `leads_page_${page}.csv`,
                    candidates.map((c) => ({
                      Name: c.name,
                      Phone: c.phone,
                      City: c.city || "",
                      Product: c.productType || "",
                      ValueINR: c.requestedAmount || 0,
                      Status: c.status,
                      AssignedTo: c.assignedTo?.name || "Unassigned",
                      TotalCalls: c.totalCalls,
                    }))
                  )
                }
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold disabled:opacity-40 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>

              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                title="Rows per page"
                className="px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800"
              >
                <option value={25}>25 / pg</option>
                <option value={50}>50 / pg</option>
                <option value={100}>100 / pg</option>
                <option value={250}>250 / pg</option>
              </select>
            </div>

            {showMoreFilters && (
              <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2.5">
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setPage(1);
                  }}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold bg-slate-50/70"
                >
                  <option value="">Exact Status: Any</option>
                  {STATUS_OPTIONS.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>

                {isAdmin && (
                  <select
                    value={batchFilter}
                    onChange={(e) => {
                      setBatchFilter(e.target.value);
                      setPage(1);
                    }}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold bg-slate-50/70"
                  >
                    <option value="">All Excel Batches</option>
                    {batchOptions
                      .filter((b) => b.insertedCount > 0 || b._id === batchFilter)
                      .map((b) => (
                        <option key={b._id} value={b._id}>
                          {b.batchName} ({b.insertedCount.toLocaleString()})
                        </option>
                      ))}
                  </select>
                )}

                <input
                  type="month"
                  title="Filter by Month"
                  value={monthFilter}
                  onChange={(e) => {
                    setMonthFilter(e.target.value);
                    setPage(1);
                  }}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs bg-slate-50/70"
                />
                <input
                  type="date"
                  title="Filter by Exact Date"
                  value={dateFilter}
                  onChange={(e) => {
                    setDateFilter(e.target.value);
                    setDatePreset("all");
                    setPage(1);
                  }}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs bg-slate-50/70"
                />
              </div>
            )}
          </SurfaceCard>

          <SurfaceCard className="overflow-hidden">
            {hasAnyFilter && (
              <div className="px-5 py-2.5 bg-slate-50/90 border-b border-slate-200/70 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-bold text-slate-500">Active Filters:</span>
                  {queueFilter !== "all" && !statusFilter && (
                    <button
                      type="button"
                      onClick={() => setQueueFilter("all")}
                      className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200 font-semibold text-slate-700 cursor-pointer"
                    >
                      Queue: {queueFilter} ×
                    </button>
                  )}
                  {datePreset !== "all" && !dateFilter && (
                    <button
                      type="button"
                      onClick={() => setDatePreset("all")}
                      className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200 font-semibold text-slate-700 cursor-pointer"
                    >
                      Period: {datePreset} ×
                    </button>
                  )}
                  {search && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchInput("");
                        setSearch("");
                      }}
                      className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200 font-semibold text-slate-700 cursor-pointer"
                    >
                      Search: {search} ×
                    </button>
                  )}
                  {statusFilter && (
                    <button
                      type="button"
                      onClick={() => setStatusFilter("")}
                      className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200 font-semibold text-slate-700 cursor-pointer"
                    >
                      Status: {statusFilter} ×
                    </button>
                  )}
                  {assignedFilter && (
                    <button
                      type="button"
                      onClick={() => setAssignedFilter("")}
                      className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200 font-semibold text-slate-700 cursor-pointer"
                    >
                      Owner:{" "}
                      {assignedFilter === "unassigned"
                        ? "Unassigned"
                        : assignedFilter === "assigned"
                          ? "Assigned"
                          : employees.find((e) => e._id === assignedFilter)?.name ||
                            "Employee"}{" "}
                      ×
                    </button>
                  )}
                  {batchFilter && (
                    <button
                      type="button"
                      onClick={() => setBatchFilter("")}
                      className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200 font-semibold text-slate-700 cursor-pointer"
                    >
                      Batch:{" "}
                      {batchOptions.find((b) => b._id === batchFilter)?.batchName ||
                        "Selected"}{" "}
                      ×
                    </button>
                  )}
                  {(monthFilter || dateFilter) && (
                    <button
                      type="button"
                      onClick={() => {
                        setMonthFilter("");
                        setDateFilter("");
                      }}
                      className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200 font-semibold text-slate-700 cursor-pointer"
                    >
                      Date: {dateFilter || monthFilter} ×
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#4C5CE5] hover:underline cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Clear All Filters
                </button>
              </div>
            )}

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
                        {hasAnyFilter && poolStats.totalLeads > 0 ? (
                          <EmptyState
                            icon={Users}
                            title={`No leads match your active filters (${poolStats.totalLeads.toLocaleString()} leads in CRM)`}
                            description="Clear the active Employee, Batch, or Status filter above to view your leads."
                            action={
                              <button
                                onClick={resetAllFilters}
                                className="px-4 py-2 rounded-full bg-[#4C5CE5] text-white text-xs font-bold cursor-pointer"
                              >
                                Reset Filters & Show All {poolStats.totalLeads.toLocaleString()} Leads
                              </button>
                            }
                          />
                        ) : (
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
                        )}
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
                                setCallError("");
                                setCallTarget(c);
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
          {batches.some((b) => b.insertedCount === 0 || b.status === "failed") && (
            <div className="px-5 py-3 bg-amber-50/70 border-b border-amber-200/70 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-amber-900">
                Some upload batches have 0 inserted leads (empty or duplicate files).
              </span>
              <button
                type="button"
                onClick={cleanupFailedBatches}
                className="px-3.5 py-1.5 rounded-full bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer"
              >
                Clean Empty / Failed Batches
              </button>
            </div>
          )}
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
          <div className="p-3 rounded-2xl bg-[#F8FAFE] border border-slate-200/80 space-y-2.5">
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
              500-row chunked import • Works with any Excel header layout
            </span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleExcelFile}
              className="hidden"
            />
          </label>

          {excelColumns.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-slate-800">
                  Map Your Excel Columns (Auto-Detected)
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-full font-bold ${
                    validMappedCount > 0
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-rose-100 text-rose-700"
                  }`}
                >
                  Valid: {validMappedCount.toLocaleString()} /{" "}
                  {mappedRows.length.toLocaleString()} rows
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Name Column *
                  </label>
                  <select
                    value={nameColIdx}
                    onChange={(e) => setNameColIdx(Number(e.target.value))}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold"
                  >
                    {excelColumns.map((col) => (
                      <option key={col.index} value={col.index}>
                        {col.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Number / Phone Column *
                  </label>
                  <select
                    value={phoneColIdx}
                    onChange={(e) => setPhoneColIdx(Number(e.target.value))}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold"
                  >
                    {excelColumns.map((col) => (
                      <option key={col.index} value={col.index}>
                        {col.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Location / City Column
                  </label>
                  <select
                    value={cityColIdx}
                    onChange={(e) => setCityColIdx(Number(e.target.value))}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold"
                  >
                    <option value={-1}>-- None / Skip --</option>
                    {excelColumns.map((col) => (
                      <option key={col.index} value={col.index}>
                        {col.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}

          {mappedRows.length > 0 && (
            <div className="rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                <span className="font-bold text-slate-800">
                  Live Preview ({mappedRows.length.toLocaleString()} rows)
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
                  {mappedRows.slice(0, 5).map((r, i) => (
                    <tr key={i}>
                      <td className="py-1.5 px-3 text-slate-400">
                        {r.rowNumber}
                      </td>
                      <td className="py-1.5 px-3 font-semibold text-slate-800">
                        {r.name || "—"}
                      </td>
                      <td className="py-1.5 px-3 font-mono text-slate-700">
                        {r.phone || "—"}
                      </td>
                      <td className="py-1.5 px-3 text-slate-600">
                        {r.city || "—"}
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
              disabled={uploadingBulk || mappedRows.length === 0 || validMappedCount === 0}
              onClick={runChunkedUpload}
              className="px-5 py-2 rounded-xl bg-[#4C5CE5] hover:bg-[#3e4ed6] disabled:opacity-50 text-white text-sm font-bold cursor-pointer"
            >
              {uploadingBulk
                ? "Importing..."
                : `Import ${validMappedCount.toLocaleString()} Valid Leads`}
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
