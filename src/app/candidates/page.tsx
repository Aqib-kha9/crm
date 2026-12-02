"use client";

import React, { useEffect, useState, useCallback } from "react";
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
  Download,
  Users,
  CloudUpload,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { Modal } from "@/components/Modal";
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

export default function CandidatesPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";

  const [candidates, setCandidates] = useState<CandidateRow[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [batches, setBatches] = useState<UploadBatchRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"list" | "batches">("list");

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [assignedFilter, setAssignedFilter] = useState("");
  const [monthFilter, setMonthFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [selectedCandidateIds, setSelectedCandidateIds] = useState<string[]>([]);
  const [errorBatch, setErrorBatch] = useState<UploadBatchRow | null>(null);
  const [formError, setFormError] = useState("");
  const [callError, setCallError] = useState("");
  const [bulkError, setBulkError] = useState("");

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CandidateRow | null>(null);
  const [formState, setFormState] = useState({
    name: "",
    phone: "",
    alternatePhone: "",
    email: "",
    city: "",
    state: "",
    productType: "Personal Loan",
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
    totalRows: number;
    insertedCount: number;
    duplicateCount: number;
    errorCount: number;
  } | null>(null);

  const loadCandidates = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        limit: "25",
      });
      if (search) qs.set("search", search);
      if (statusFilter) qs.set("status", statusFilter);
      if (assignedFilter) qs.set("assignedTo", assignedFilter);
      if (monthFilter) qs.set("monthKey", monthFilter);
      if (dateFilter) qs.set("dateKey", dateFilter);

      const res = await api.get<{
        candidates: CandidateRow[];
        pagination: { total: number; totalPages: number };
        employees: EmployeeOption[];
      }>(`/api/candidates?${qs.toString()}`);

      setCandidates(res.candidates);
      setSelectedCandidateIds([]);
      setTotalPages(res.pagination.totalPages);
      setTotalCount(res.pagination.total);
      if (res.employees?.length) setEmployees(res.employees);
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter, assignedFilter, monthFilter, dateFilter]);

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
      productType: "Personal Loan",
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
      productType: c.productType || "Personal Loan",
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

  const bulkDeleteCandidates = async () => {
    if (!selectedCandidateIds.length) return;
    if (
      !confirm(
        `Delete ${selectedCandidateIds.length} selected candidates permanently?`
      )
    )
      return;
    await api.delete("/api/candidates", { ids: selectedCandidateIds });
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
            lowerMap["candidate name"] ||
            lowerMap["full name"] ||
            lowerMap.candidate ||
            "",
          phone:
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
          city: lowerMap.city || lowerMap.location || "",
          state: lowerMap.state || "",
          source: lowerMap.source || "Excel Upload",
          productType:
            lowerMap.producttype ||
            lowerMap.product ||
            lowerMap.loan ||
            lowerMap["loan type"] ||
            "Personal Loan",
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

    const CHUNK_SIZE = 500;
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
          batchTotals: typeof latestTotals;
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
      setBulkResult(latestTotals);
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
    exportToCsv("candidate_upload_sample.csv", [
      {
        Name: "Rahul Sharma",
        Phone: "9876543210",
        Email: "rahul@example.com",
        City: "Delhi",
        State: "Delhi",
        ProductType: "Personal Loan",
        RequestedAmount: 350000,
        Source: "Facebook Ads",
        Notes: "Interested in quick disbursal",
      },
    ]);
  };

  return (
    <AppShell
      title="Candidates & Lead Pipeline"
      subtitle={`${totalCount.toLocaleString()} total records • Indexed for 60,000+ monthly leads`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <button
              onClick={() => setBulkOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white hover:bg-[#EEF2FF] text-[#4C5CE5] text-xs font-semibold shadow-2xs transition cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Bulk Upload Excel
            </button>
          )}
          <button
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#4C5CE5] hover:bg-[#3e4ed6] text-white text-xs font-semibold shadow-sm shadow-[#4C5CE5]/25 transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Candidate
          </button>
        </div>
      }
    >
      {isAdmin && (
        <div className="inline-flex p-1 rounded-full bg-white mb-5 shadow-2xs">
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
            Bulk Upload Batches
          </button>
        </div>
      )}

      {activeTab === "list" ? (
        <>
          {/* Filter Bar */}
          <SurfaceCard className="p-4 mb-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="relative lg:col-span-2">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search candidate name, phone, email or city..."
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
                <option value="">All Employees</option>
                <option value="unassigned">Unassigned Leads</option>
                {employees.map((emp) => (
                  <option key={emp._id} value={emp._id}>
                    {emp.name} ({emp.employeeCode})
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
              className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-slate-50/50 focus:bg-white"
            />
            <input
              type="date"
              title="Filter by Exact Date"
              value={dateFilter}
              onChange={(e) => {
                setDateFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-slate-50/50 focus:bg-white"
            />
          </SurfaceCard>

          <SurfaceCard className="overflow-hidden">
            {isAdmin && selectedCandidateIds.length > 0 && (
              <div className="px-5 py-2.5 bg-[#EEF2FF] border-b border-indigo-100 flex items-center justify-between text-xs">
                <span className="font-bold text-[#4C5CE5]">
                  {selectedCandidateIds.length} candidate(s) selected
                </span>
                <button
                  onClick={bulkDeleteCandidates}
                  className="px-3 py-1 rounded-full bg-[#D93025] text-white font-semibold cursor-pointer"
                >
                  Delete Selected
                </button>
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
                    <th className="py-3.5 px-4">Contact & City</th>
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
                      <td colSpan={7} className="py-12 text-center text-slate-400 text-xs">
                        Loading candidate directory...
                      </td>
                    </tr>
                  ) : candidates.length === 0 ? (
                    <tr>
                      <td colSpan={7}>
                        <EmptyState
                          icon={Users}
                          title="No candidates found"
                          description="Add a new candidate or import leads via Excel/CSV bulk upload."
                          action={
                            <button
                              onClick={openCreateModal}
                              className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold"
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
                            {c.city || "India"}
                          </p>
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="text-xs font-semibold text-slate-800">
                            {c.productType || "Personal Loan"}
                          </p>
                          <p className="text-xs text-slate-500 tabular-nums">
                            {formatCurrencyINR(c.requestedAmount || 0)}
                          </p>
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

            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/40 flex items-center justify-between text-xs text-slate-600">
              <span>
                Page <strong>{page}</strong> of <strong>{totalPages}</strong> (
                {totalCount.toLocaleString()} records)
              </span>
              <div className="flex items-center gap-2">
                <button
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="p-1.5 rounded-xl border border-slate-200 bg-white disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="p-1.5 rounded-xl border border-slate-200 bg-white disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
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
                    <td className="py-3.5 px-4 font-bold tabular-nums">{b.totalRows}</td>
                    <td className="py-3.5 px-4 text-emerald-600 font-bold tabular-nums">
                      {b.insertedCount}
                    </td>
                    <td className="py-3.5 px-4 text-amber-600 font-bold tabular-nums">
                      {b.duplicateCount}
                    </td>
                    <td className="py-3.5 px-4 text-rose-600 font-bold tabular-nums">
                      {b.errorCount}
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusBadge status={b.status} />
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      <div className="inline-flex items-center gap-2">
                        {(b.importErrors?.length ?? 0) > 0 && (
                          <button
                            onClick={() => setErrorBatch(b)}
                            className="px-3 py-1.5 rounded-xl bg-[#EEF2FF] text-[#4C5CE5] hover:bg-indigo-100 text-xs font-bold cursor-pointer"
                          >
                            Error Report ({b.importErrors?.length})
                          </button>
                        )}
                        <button
                          onClick={() => deleteBatch(b._id)}
                          className="px-3 py-1.5 rounded-xl bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-bold cursor-pointer"
                        >
                          Rollback Batch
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
                Phone Number *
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
                Email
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
                City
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
                Product / Loan Type
              </label>
              <input
                value={formState.productType}
                onChange={(e) =>
                  setFormState({ ...formState, productType: e.target.value })
                }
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

      {/* Bulk Upload Modal */}
      <Modal
        open={bulkOpen}
        onClose={() => !uploadingBulk && setBulkOpen(false)}
        title="Bulk Upload Candidates (Excel / CSV)"
        subtitle="Client-side Excel parser + 500-row chunked serverless ingestion"
        maxWidthClass="max-w-2xl"
      >
        {bulkError && (
          <div className="mb-3 p-3 rounded-xl bg-[#FDECEC] text-[#D93025] text-xs font-semibold">
            {bulkError}
          </div>
        )}
        <div className="space-y-4">
          <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-xl p-3">
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <FileSpreadsheet className="w-4 h-4 text-indigo-600" />
              <span>Name, Phone, Email, City, ProductType, RequestedAmount</span>
            </div>
            <button
              type="button"
              onClick={downloadSampleTemplate}
              className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 hover:underline cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Sample CSV
            </button>
          </div>

          <label className="flex flex-col items-center justify-center p-6 rounded-2xl border-2 border-dashed border-indigo-200 bg-indigo-50/30 hover:bg-indigo-50/60 transition cursor-pointer text-center">
            <CloudUpload className="w-8 h-8 text-indigo-600 mb-2" />
            <span className="text-sm font-bold text-slate-800">
              {bulkFileName || "Click to choose .xlsx, .xls or .csv file"}
            </span>
            <span className="text-xs text-slate-500 mt-0.5">
              Supports 2,000–10,000+ rows per batch with duplicate detection
            </span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleExcelFile}
              className="hidden"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Batch Name
              </label>
              <input
                value={bulkBatchName}
                onChange={(e) => setBulkBatchName(e.target.value)}
                placeholder="e.g. Dec 2026 Leads Batch 1"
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
              Lead Allocation Mode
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
              <option value="unassigned">Keep Unassigned (Allocate Later)</option>
              <option value="round_robin">
                Auto-Distribute Equally (Round Robin)
              </option>
              <option value="specific_employee">
                Assign All to Selected Employee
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

          {parsedRows.length > 0 && (
            <div className="p-3.5 rounded-xl bg-indigo-50 border border-indigo-100 text-xs text-indigo-800 font-semibold">
              Parsed{" "}
              <span className="font-extrabold">
                {parsedRows.length.toLocaleString()}
              </span>{" "}
              rows ready to import.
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
                  className="h-full bg-gradient-to-r from-indigo-600 to-violet-600 transition-all"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          {bulkResult && (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1">
              <p className="font-bold text-sm">Import Completed</p>
              <p>
                Processed: {bulkResult.totalRows} • Inserted:{" "}
                <strong className="text-emerald-700">
                  {bulkResult.insertedCount}
                </strong>{" "}
                • Duplicates:{" "}
                <strong className="text-amber-700">
                  {bulkResult.duplicateCount}
                </strong>{" "}
                • Errors:{" "}
                <strong className="text-rose-700">{bulkResult.errorCount}</strong>
              </p>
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
              className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-bold"
            >
              {uploadingBulk ? "Importing..." : "Start Bulk Import"}
            </button>
          </div>
        </div>
      </Modal>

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
