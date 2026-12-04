"use client";

import React, { useEffect, useState, useCallback, useMemo } from "react";
import Link from "next/link";
import {
  Plus,
  Edit3,
  Trash2,
  Power,
  UserCog,
  ClipboardCheck,
  ShieldCheck,
  Search,
  Download,
  PhoneCall,
  Users,
  IndianRupee,
  FolderCheck,
  Eye,
  EyeOff,
  KeyRound,
  CheckCircle2,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Lock,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Modal } from "@/components/Modal";
import { AvatarInitials, EmptyState, SurfaceCard } from "@/components/UiPrimitives";
import { useAuth } from "@/components/AuthProvider";
import { api, formatCurrencyINR, formatDateTime, exportToCsv } from "@/lib/client-api";

interface EmployeeRow {
  _id: string;
  name: string;
  email: string;
  phone: string;
  role: "admin" | "employee";
  employeeCode: string;
  department?: string;
  designation?: string;
  isActive: boolean;
  shiftStart: string;
  shiftEnd: string;
  lastLoginAt?: string;
  createdAt?: string;
  metrics: {
    assignedCandidates: number;
    totalCalls: number;
    receivedCalls: number;
    interestedCalls?: number;
    filesLoggedIn: number;
    disbursedCount: number;
    disbursedAmount: number;
  };
}

type RoleFilter = "all" | "employee" | "admin";
type StatusFilter = "all" | "active" | "inactive";
type SortOption = "default" | "disbursed" | "calls" | "leads" | "name";

function generateStrongPassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789@#!";
  let out = "Fg";
  for (let i = 0; i < 8; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export default function EmployeesPage() {
  const { user: currentUser, settings } = useAuth();
  const isAdmin = currentUser?.role === "admin";

  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters, search, sort & pagination
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sortBy, setSortBy] = useState<SortOption>("default");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  // Create / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<EmployeeRow | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    password: "",
    role: "employee" as "admin" | "employee",
    department: "Sales & Calling",
    designation: "Telecaller",
    shiftStart: "09:30",
    shiftEnd: "18:30",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [banner, setBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadEmployees = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<{ employees: EmployeeRow[] }>("/api/employees");
      setEmployees(res.employees || []);
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to load team accounts",
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadEmployees();
  }, [loadEmployees]);

  // Summary metrics across calling agents
  const teamStats = useMemo(() => {
    const onlyAgents = employees.filter((e) => e.role === "employee");
    const activeAgents = onlyAgents.filter((e) => e.isActive).length;
    const totalAssigned = employees.reduce(
      (s, e) => s + (e.metrics?.assignedCandidates || 0),
      0
    );
    const totalCalls = employees.reduce((s, e) => s + (e.metrics?.totalCalls || 0), 0);
    const totalReceived = employees.reduce(
      (s, e) => s + (e.metrics?.receivedCalls || 0),
      0
    );
    const totalFiles = employees.reduce(
      (s, e) => s + (e.metrics?.filesLoggedIn || 0),
      0
    );
    const totalDisbursedCount = employees.reduce(
      (s, e) => s + (e.metrics?.disbursedCount || 0),
      0
    );
    const totalDisbursedAmount = employees.reduce(
      (s, e) => s + (e.metrics?.disbursedAmount || 0),
      0
    );
    const connectPct =
      totalCalls > 0 ? Math.round((totalReceived / totalCalls) * 100) : 0;

    return {
      empCount: onlyAgents.length,
      activeAgents,
      adminCount: employees.filter((e) => e.role === "admin").length,
      totalAssigned,
      totalCalls,
      totalReceived,
      connectPct,
      totalFiles,
      totalDisbursedCount,
      totalDisbursedAmount,
    };
  }, [employees]);

  const maxAllowed = settings?.maxEmployeeAccounts ?? 15;
  const quotaPct = Math.min(100, Math.round((teamStats.empCount / maxAllowed) * 100));

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = employees.filter((e) => {
      if (roleFilter !== "all" && e.role !== roleFilter) return false;
      if (statusFilter === "active" && !e.isActive) return false;
      if (statusFilter === "inactive" && e.isActive) return false;
      if (q) {
        const hay = [
          e.name,
          e.employeeCode,
          e.email,
          e.phone,
          e.department || "",
          e.designation || "",
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortBy === "disbursed") {
      return [...list].sort(
        (a, b) => (b.metrics?.disbursedAmount || 0) - (a.metrics?.disbursedAmount || 0)
      );
    }
    if (sortBy === "calls") {
      return [...list].sort(
        (a, b) => (b.metrics?.totalCalls || 0) - (a.metrics?.totalCalls || 0)
      );
    }
    if (sortBy === "leads") {
      return [...list].sort(
        (a, b) =>
          (b.metrics?.assignedCandidates || 0) - (a.metrics?.assignedCandidates || 0)
      );
    }
    if (sortBy === "name") {
      return [...list].sort((a, b) => a.name.localeCompare(b.name));
    }
    return list;
  }, [employees, roleFilter, statusFilter, search, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredEmployees.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedEmployees = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredEmployees.slice(start, start + pageSize);
  }, [filteredEmployees, safePage, pageSize]);

  const openCreate = () => {
    setEditing(null);
    setError("");
    setShowPassword(false);
    setForm({
      name: "",
      email: "",
      phone: "",
      password: "",
      role: "employee",
      department: "Sales & Calling",
      designation: "Telecaller",
      shiftStart: settings?.defaultShiftStart || "09:30",
      shiftEnd: settings?.defaultShiftEnd || "18:30",
    });
    setModalOpen(true);
  };

  const openEdit = (emp: EmployeeRow) => {
    setEditing(emp);
    setError("");
    setShowPassword(false);
    setForm({
      name: emp.name,
      email: emp.email,
      phone: emp.phone,
      password: "",
      role: emp.role,
      department: emp.department || "Sales & Calling",
      designation: emp.designation || (emp.role === "admin" ? "CRM Admin" : "Telecaller"),
      shiftStart: emp.shiftStart || "09:30",
      shiftEnd: emp.shiftEnd || "18:30",
    });
    setModalOpen(true);
  };

  const saveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      if (editing) {
        const payload: Record<string, unknown> = {
          name: form.name.trim(),
          phone: form.phone.trim(),
          department: form.department.trim(),
          designation: form.designation.trim(),
          shiftStart: form.shiftStart,
          shiftEnd: form.shiftEnd,
        };
        // Only send role changes for non-admin accounts so admin access cannot be accidentally revoked
        if (editing.role !== "admin") {
          payload.role = form.role;
        }
        if (form.password.trim()) {
          payload.password = form.password.trim();
        }
        await api.patch(`/api/employees/${editing._id}`, payload);
        setBanner({
          type: "ok",
          text: `Updated account details for ${form.name.trim()}.`,
        });
      } else {
        await api.post("/api/employees", form);
        setBanner({
          type: "ok",
          text: `Created new ${form.role} account for ${form.name.trim()}.`,
        });
      }
      setModalOpen(false);
      await loadEmployees();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save account");
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (emp: EmployeeRow) => {
    if (emp.role === "admin") {
      setBanner({
        type: "err",
        text: "Protected admin accounts cannot be deactivated here.",
      });
      return;
    }
    setBanner(null);
    try {
      await api.patch(`/api/employees/${emp._id}`, { isActive: !emp.isActive });
      setBanner({
        type: "ok",
        text: `${emp.name} is now ${!emp.isActive ? "Active" : "Inactive"}.`,
      });
      await loadEmployees();
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to change status",
      });
    }
  };

  const deleteEmployee = async (emp: EmployeeRow) => {
    if (emp.role === "admin") {
      setBanner({
        type: "err",
        text: "Protected admin accounts cannot be deleted.",
      });
      return;
    }
    const leadNote =
      emp.metrics.assignedCandidates > 0
        ? ` Their ${emp.metrics.assignedCandidates} assigned lead(s) will move back to the Unassigned Pool.`
        : "";
    if (!confirm(`Delete ${emp.name} (${emp.employeeCode})?${leadNote}`)) {
      return;
    }
    setBanner(null);
    try {
      await api.delete(`/api/employees/${emp._id}`);
      setBanner({
        type: "ok",
        text: `Deleted ${emp.name} (${emp.employeeCode}).${leadNote}`,
      });
      await loadEmployees();
    } catch (err) {
      setBanner({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to delete employee",
      });
    }
  };

  const handleExportCsv = () => {
    if (filteredEmployees.length === 0) return;
    exportToCsv(
      "team_performance_directory.csv",
      filteredEmployees.map((e) => ({
        Code: e.employeeCode,
        Name: e.name,
        Role: e.role,
        Email: e.email,
        Phone: e.phone,
        Department: e.department || "",
        Designation: e.designation || "",
        Shift: `${e.shiftStart} - ${e.shiftEnd}`,
        Status: e.isActive ? "Active" : "Inactive",
        AssignedLeads: e.metrics?.assignedCandidates ?? 0,
        TotalCalls: e.metrics?.totalCalls ?? 0,
        ReceivedCalls: e.metrics?.receivedCalls ?? 0,
        FilesLoggedIn: e.metrics?.filesLoggedIn ?? 0,
        DisbursedCount: e.metrics?.disbursedCount ?? 0,
        DisbursedAmountINR: e.metrics?.disbursedAmount ?? 0,
        LastLogin: e.lastLoginAt ? formatDateTime(e.lastLoginAt) : "Never",
      }))
    );
  };

  if (currentUser && !isAdmin) {
    return (
      <AppShell title="Team & Employee Management" subtitle="Admin access required">
        <SurfaceCard className="p-10 text-center">
          <p className="text-sm font-semibold text-slate-700">
            Only administrators can manage team accounts and credentials.
          </p>
        </SurfaceCard>
      </AppShell>
    );
  }

  const startRow =
    filteredEmployees.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endRow = Math.min(filteredEmployees.length, safePage * pageSize);

  return (
    <AppShell
      title="Team & Employee Management"
      subtitle="Manage credentials, shifts, activation status, and per-agent performance with protected Admin access"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/employees/activity"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white hover:bg-[#EEF2FF] text-[#4C5CE5] text-xs font-bold shadow-2xs transition"
          >
            <ClipboardCheck className="w-4 h-4" />
            Meeting & Activity Review
          </Link>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredEmployees.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white hover:bg-[#EEF2FF] text-slate-700 text-xs font-bold shadow-2xs disabled:opacity-50 cursor-pointer transition"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#4C5CE5] hover:bg-[#3e4ed6] text-white text-xs font-bold shadow-sm cursor-pointer transition"
          >
            <Plus className="w-4 h-4" />
            Add Employee
          </button>
        </div>
      }
    >
      {/* Top KPI Cards + Quota Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <div className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)] border border-white">
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Calling Team Quota</span>
            <Users className="w-4 h-4 text-[#4C5CE5]" />
          </div>
          <p className="text-2xl font-bold text-[#141b2d] mt-1.5 tabular-nums">
            {teamStats.empCount} / {maxAllowed}
          </p>
          <div className="mt-2 space-y-1">
            <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full ${
                  quotaPct >= 90
                    ? "bg-amber-500"
                    : "bg-gradient-to-r from-[#4C5CE5] to-violet-600"
                }`}
                style={{ width: `${quotaPct}%` }}
              />
            </div>
            <p className="text-[11px] text-slate-400 flex justify-between">
              <span>{teamStats.activeAgents} active agents</span>
              <span>{quotaPct}% used</span>
            </p>
          </div>
        </div>

        <Link
          href="/candidates"
          className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)] border border-white hover:border-indigo-200 transition"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Assigned Leads</span>
            <UserCog className="w-4 h-4 text-violet-600" />
          </div>
          <p className="text-2xl font-bold text-[#141b2d] mt-1.5 tabular-nums">
            {teamStats.totalAssigned.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            Click to manage lead allocations
          </p>
        </Link>

        <Link
          href="/calls"
          className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)] border border-white hover:border-indigo-200 transition"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Team Calls Logged</span>
            <PhoneCall className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold text-[#141b2d] mt-1.5 tabular-nums">
            {teamStats.totalCalls.toLocaleString()}
          </p>
          <p className="text-[11px] text-emerald-600 font-semibold mt-1">
            {teamStats.totalReceived.toLocaleString()} received ({teamStats.connectPct}% connect)
          </p>
        </Link>

        <Link
          href="/file-logins"
          className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)] border border-white hover:border-indigo-200 transition"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
            <span>Total Disbursed</span>
            <IndianRupee className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-bold text-[#141b2d] mt-1.5 tabular-nums">
            {formatCurrencyINR(teamStats.totalDisbursedAmount)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1 flex items-center gap-1">
            <FolderCheck className="w-3 h-3" />
            {teamStats.totalFiles} files • {teamStats.totalDisbursedCount} disbursed
          </p>
        </Link>
      </div>

      {banner && (
        <div
          className={`mb-4 px-4 py-3 rounded-2xl border flex items-center justify-between gap-3 text-xs font-semibold ${
            banner.type === "ok"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-700"
          }`}
        >
          <span className="flex items-center gap-2">
            {banner.type === "ok" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            {banner.text}
          </span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="opacity-60 hover:opacity-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Search, Filter & Sort Toolbar */}
      <SurfaceCard className="p-4 mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-1 rounded-xl bg-slate-100 gap-1">
            {(
              [
                { id: "all", label: `All (${employees.length})` },
                { id: "employee", label: `Calling Team (${teamStats.empCount})` },
                { id: "admin", label: `Admins (${teamStats.adminCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setRoleFilter(tab.id);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition ${
                  roleFilter === tab.id
                    ? "bg-[#4C5CE5] text-white shadow-2xs"
                    : "text-slate-600 hover:bg-white"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as StatusFilter);
              setPage(1);
            }}
            className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700"
          >
            <option value="all">All Status</option>
            <option value="active">Active Only</option>
            <option value="inactive">Inactive Only</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value as SortOption);
              setPage(1);
            }}
            className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700"
          >
            <option value="default">Sort: Recently Added</option>
            <option value="disbursed">Sort: Highest Disbursed ₹</option>
            <option value="calls">Sort: Most Calls</option>
            <option value="leads">Sort: Most Leads</option>
            <option value="name">Sort: Name A–Z</option>
          </select>
        </div>

        <div className="relative flex-1 min-w-56 max-w-sm">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search name, code (EMP-001), email, phone..."
            className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800"
          />
        </div>
      </SurfaceCard>

      {/* Main Directory Table */}
      <SurfaceCard className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50/90 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200/80">
              <tr>
                <th className="py-3.5 px-5">Team Member</th>
                <th className="py-3.5 px-4">Role & Shift</th>
                <th className="py-3.5 px-4">Leads</th>
                <th className="py-3.5 px-4">Calls (Rec.)</th>
                <th className="py-3.5 px-4">Files & Disbursed</th>
                <th className="py-3.5 px-4">Status & Login</th>
                <th className="py-3.5 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400 text-xs">
                    Loading team directory...
                  </td>
                </tr>
              ) : paginatedEmployees.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <EmptyState
                      icon={UserCog}
                      title="No matching accounts"
                      description="Adjust your filters or add a new calling agent account."
                    />
                  </td>
                </tr>
              ) : (
                paginatedEmployees.map((e) => {
                  const isProtectedAdmin = e.role === "admin";
                  const isSelf = currentUser?._id === e._id;
                  const canEditAccount =
                    !isProtectedAdmin ||
                    isSelf ||
                    e.employeeCode !== "ADM-001";
                  const empConnectPct =
                    e.metrics.totalCalls > 0
                      ? Math.round(
                          (e.metrics.receivedCalls / e.metrics.totalCalls) * 100
                        )
                      : 0;

                  return (
                    <tr
                      key={e._id}
                      className={`transition ${
                        isProtectedAdmin
                          ? "bg-indigo-50/20 hover:bg-indigo-50/40"
                          : "hover:bg-slate-50/70"
                      }`}
                    >
                      <td className="py-3.5 px-5">
                        <div className="flex items-center gap-3">
                          <AvatarInitials name={e.name} size="md" />
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="font-bold text-slate-900 text-sm">
                                {e.name}
                              </p>
                              <span className="text-xs font-mono text-[#4C5CE5] font-semibold">
                                ({e.employeeCode})
                              </span>
                              {isProtectedAdmin && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EEF2FF] text-[#4C5CE5] text-[10px] font-bold">
                                  <ShieldCheck className="w-3 h-3" />
                                  {isSelf ? "You • Protected" : "Protected Admin"}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-500">
                              {e.email} • {e.phone}
                            </p>
                            {(e.department || e.designation) && (
                              <p className="text-[11px] text-slate-400">
                                {e.department || "Sales & Calling"} •{" "}
                                {e.designation || "Telecaller"}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-xs">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                            isProtectedAdmin
                              ? "bg-indigo-100 text-indigo-800"
                              : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {e.role}
                        </span>
                        <p className="text-slate-600 font-medium mt-1">
                          {e.shiftStart} – {e.shiftEnd}
                        </p>
                      </td>

                      <td className="py-3.5 px-4">
                        <Link
                          href={`/candidates?assignedTo=${e._id}`}
                          className="inline-flex items-center px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-[#EEF2FF] text-slate-800 hover:text-[#4C5CE5] font-bold text-xs tabular-nums transition"
                        >
                          {e.metrics.assignedCandidates.toLocaleString()}
                        </Link>
                      </td>

                      <td className="py-3.5 px-4 text-xs tabular-nums">
                        <p className="font-semibold text-slate-800">
                          {e.metrics.totalCalls}{" "}
                          <span className="text-emerald-600 font-bold">
                            ({e.metrics.receivedCalls} rec.)
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {empConnectPct}% connect rate
                        </p>
                      </td>

                      <td className="py-3.5 px-4 text-xs tabular-nums">
                        <p className="text-slate-700">
                          {e.metrics.filesLoggedIn} files •{" "}
                          <strong>{e.metrics.disbursedCount}</strong> disbursed
                        </p>
                        <p className="font-bold text-slate-900">
                          {formatCurrencyINR(e.metrics.disbursedAmount)}
                        </p>
                      </td>

                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                            e.isActive
                              ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                              : "bg-rose-50 text-rose-700 ring-1 ring-rose-200"
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              e.isActive ? "bg-emerald-500" : "bg-rose-500"
                            }`}
                          />
                          {e.isActive ? "Active" : "Inactive"}
                        </span>
                        <p className="text-[10px] text-slate-400 mt-1">
                          {e.lastLoginAt
                            ? `Login: ${formatDateTime(e.lastLoginAt)}`
                            : "No login recorded"}
                        </p>
                      </td>

                      <td className="py-3.5 px-5">
                        <div className="flex justify-end items-center gap-1.5">
                          <Link
                            href={`/employees/activity?employees=${e._id}`}
                            title="Open Full Activity & Meeting Review"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#EEF2FF] text-[#4C5CE5] hover:bg-indigo-100 text-xs font-bold"
                          >
                            <ClipboardCheck className="w-3.5 h-3.5" />
                            Activity
                          </Link>

                          {canEditAccount && (
                            <button
                              type="button"
                              onClick={() => openEdit(e)}
                              title={
                                isProtectedAdmin
                                  ? "Edit profile & shift (role & access locked)"
                                  : "Edit employee account"
                              }
                              className="p-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {isProtectedAdmin ? (
                            <span
                              title="Admin accounts cannot be deactivated or deleted here to prevent losing access"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-400 text-[11px] font-semibold select-none"
                            >
                              <Lock className="w-3.5 h-3.5" />
                              Locked
                            </span>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => toggleActive(e)}
                                title={e.isActive ? "Deactivate" : "Activate"}
                                className={`p-2 rounded-xl cursor-pointer transition ${
                                  e.isActive
                                    ? "bg-slate-100 text-slate-700 hover:bg-amber-50 hover:text-amber-700"
                                    : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                }`}
                              >
                                <Power className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteEmployee(e)}
                                title="Delete Employee"
                                className="p-2 rounded-xl bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="px-5 py-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <span>
              Showing <strong>{startRow}</strong>–<strong>{endRow}</strong> of{" "}
              <strong>{filteredEmployees.length}</strong> accounts
            </span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold"
            >
              {[10, 15, 25, 50].map((n) => (
                <option key={n} value={n}>
                  {n} / page
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage(1)}
              className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"
            >
              <ChevronsLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-3 font-semibold text-slate-700">
              Page {safePage} of {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage(totalPages)}
              className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"
            >
              <ChevronsRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </SurfaceCard>

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editing
            ? editing.role === "admin"
              ? `Edit Admin Profile (${editing.employeeCode})`
              : `Edit Employee (${editing.employeeCode})`
            : "Create Team Account"
        }
      >
        {error && (
          <div className="mb-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
            {error}
          </div>
        )}
        {editing?.role === "admin" && (
          <div className="mb-3 p-3 rounded-xl bg-[#EEF2FF] border border-indigo-200 text-[#4C5CE5] text-xs font-semibold flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            Role and Active status are locked for Admin accounts to prevent accidental lockout.
          </div>
        )}

        <form onSubmit={saveEmployee} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                Full Name *
              </label>
              <input
                required
                placeholder="Full Name *"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                Email Address *
              </label>
              <input
                required
                type="email"
                disabled={Boolean(editing)}
                placeholder="Email *"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm disabled:bg-slate-100"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                Mobile Number *
              </label>
              <input
                required
                placeholder="10-digit Mobile *"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-bold text-slate-500">
                  {editing ? "Reset Password (optional)" : "Password *"}
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setForm({ ...form, password: generateStrongPassword() });
                    setShowPassword(true);
                  }}
                  className="inline-flex items-center gap-1 text-[10px] font-bold text-[#4C5CE5] hover:underline cursor-pointer"
                >
                  <KeyRound className="w-3 h-3" />
                  Generate
                </button>
              </div>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  required={!editing}
                  minLength={6}
                  placeholder={editing ? "Leave blank to keep existing" : "Min 6 characters"}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  className="w-full pl-3 pr-9 py-2.5 rounded-xl border border-slate-200 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                Account Role
              </label>
              <select
                disabled={editing?.role === "admin"}
                value={form.role}
                onChange={(e) =>
                  setForm({
                    ...form,
                    role: e.target.value as "admin" | "employee",
                  })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white disabled:bg-slate-100 disabled:text-slate-500"
              >
                <option value="employee">Employee (Telecaller / Agent)</option>
                <option value="admin">Admin (Protected Access)</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                Department
              </label>
              <input
                placeholder="e.g. Sales & Calling"
                value={form.department}
                onChange={(e) => setForm({ ...form, department: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">
                Designation
              </label>
              <input
                placeholder="e.g. Senior Loan Advisor"
                value={form.designation}
                onChange={(e) => setForm({ ...form, designation: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">
                  Shift Start
                </label>
                <input
                  type="time"
                  value={form.shiftStart}
                  onChange={(e) => setForm({ ...form, shiftStart: e.target.value })}
                  className="w-full px-2.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">
                  Shift End
                </label>
                <input
                  type="time"
                  value={form.shiftEnd}
                  onChange={(e) => setForm({ ...form, shiftEnd: e.target.value })}
                  className="w-full px-2.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-sm font-bold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-[#4C5CE5] hover:bg-[#3e4ed6] text-white text-sm font-bold disabled:opacity-50 cursor-pointer"
            >
              {saving
                ? "Saving..."
                : editing
                  ? "Save Changes"
                  : "Create Account"}
            </button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
