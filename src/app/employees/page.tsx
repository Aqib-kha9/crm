"use client";

import React, { useEffect, useState, useCallback } from "react";
import { Plus, Edit3, Trash2, Power, UserCog } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Modal } from "@/components/Modal";
import { AvatarInitials, EmptyState, SurfaceCard } from "@/components/UiPrimitives";
import { useAuth } from "@/components/AuthProvider";
import { api, formatCurrencyINR } from "@/lib/client-api";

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
  metrics: {
    assignedCandidates: number;
    totalCalls: number;
    receivedCalls: number;
    filesLoggedIn: number;
    disbursedCount: number;
    disbursedAmount: number;
  };
}

export default function EmployeesPage() {
  const { settings } = useAuth();
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<EmployeeRow | null>(null);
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
  const [error, setError] = useState("");

  const loadEmployees = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<{ employees: EmployeeRow[] }>("/api/employees");
      setEmployees(res.employees);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadEmployees();
  }, [loadEmployees]);

  const openCreate = () => {
    setEditing(null);
    setError("");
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
    setForm({
      name: emp.name,
      email: emp.email,
      phone: emp.phone,
      password: "",
      role: emp.role,
      department: emp.department || "Sales & Calling",
      designation: emp.designation || "Telecaller",
      shiftStart: emp.shiftStart || "09:30",
      shiftEnd: emp.shiftEnd || "18:30",
    });
    setModalOpen(true);
  };

  const saveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      if (editing) {
        const payload: Record<string, unknown> = {
          name: form.name,
          phone: form.phone,
          role: form.role,
          department: form.department,
          designation: form.designation,
          shiftStart: form.shiftStart,
          shiftEnd: form.shiftEnd,
        };
        if (form.password.trim()) payload.password = form.password.trim();
        await api.patch(`/api/employees/${editing._id}`, payload);
      } else {
        await api.post("/api/employees", form);
      }
      setModalOpen(false);
      loadEmployees();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save employee");
    }
  };

  const toggleActive = async (emp: EmployeeRow) => {
    await api.patch(`/api/employees/${emp._id}`, { isActive: !emp.isActive });
    loadEmployees();
  };

  const deleteEmployee = async (id: string) => {
    if (!confirm("Delete this employee? Their leads will become unassigned."))
      return;
    await api.delete(`/api/employees/${id}`);
    loadEmployees();
  };

  const empCount = employees.filter((e) => e.role === "employee").length;
  const maxAllowed = settings?.maxEmployeeAccounts ?? 15;
  const quotaPct = Math.min(100, Math.round((empCount / maxAllowed) * 100));

  return (
    <AppShell
      title="Team & Employee Management"
      subtitle="Manage credentials, shifts, activation status, and per-agent performance"
      actions={
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 text-white text-xs font-bold hover:from-indigo-700 hover:to-violet-700 shadow-sm cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Add Employee
        </button>
      }
    >
      {/* Quota Progress Banner */}
      <SurfaceCard className="p-5 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Employee Account Capacity
          </p>
          <p className="text-lg font-extrabold text-slate-900 mt-0.5 tabular-nums">
            {empCount} of {maxAllowed} accounts active
          </p>
        </div>
        <div className="w-full sm:w-64 space-y-1.5">
          <div className="flex justify-between text-xs font-semibold text-slate-600">
            <span>Quota Usage</span>
            <span>{quotaPct}%</span>
          </div>
          <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-indigo-600 to-violet-600 rounded-full"
              style={{ width: `${quotaPct}%` }}
            />
          </div>
        </div>
      </SurfaceCard>

      <SurfaceCard className="overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50/90 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200/80">
            <tr>
              <th className="py-3.5 px-5">Employee</th>
              <th className="py-3.5 px-4">Role & Shift</th>
              <th className="py-3.5 px-4">Leads</th>
              <th className="py-3.5 px-4">Calls (Rec.)</th>
              <th className="py-3.5 px-4">Files & Disbursed</th>
              <th className="py-3.5 px-4">Status</th>
              <th className="py-3.5 px-5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-slate-400 text-xs">
                  Loading employees...
                </td>
              </tr>
            ) : employees.length === 0 ? (
              <tr>
                <td colSpan={7}>
                  <EmptyState
                    icon={UserCog}
                    title="No team accounts"
                    description="Create employee accounts so your calling team can log in."
                  />
                </td>
              </tr>
            ) : (
              employees.map((e) => (
                <tr key={e._id} className="hover:bg-slate-50/70">
                  <td className="py-3.5 px-5">
                    <div className="flex items-center gap-3">
                      <AvatarInitials name={e.name} size="md" />
                      <div>
                        <p className="font-bold text-slate-900 text-sm">
                          {e.name}{" "}
                          <span className="text-xs font-mono text-indigo-600">
                            ({e.employeeCode})
                          </span>
                        </p>
                        <p className="text-xs text-slate-500">
                          {e.email} • {e.phone}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-xs">
                    <p className="uppercase font-bold text-slate-700">
                      {e.role}
                    </p>
                    <p className="text-slate-500">
                      {e.shiftStart} – {e.shiftEnd}
                    </p>
                  </td>
                  <td className="py-3.5 px-4 font-bold tabular-nums">
                    {e.metrics.assignedCandidates}
                  </td>
                  <td className="py-3.5 px-4 text-xs tabular-nums">
                    {e.metrics.totalCalls}{" "}
                    <span className="text-emerald-600 font-bold">
                      ({e.metrics.receivedCalls})
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-xs tabular-nums">
                    <p>
                      {e.metrics.filesLoggedIn} files •{" "}
                      <strong>{e.metrics.disbursedCount}</strong> disbursed
                    </p>
                    <p className="text-slate-500">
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
                  </td>
                  <td className="py-3.5 px-5">
                    <div className="flex justify-end gap-1.5">
                      <button
                        onClick={() => toggleActive(e)}
                        title={e.isActive ? "Deactivate" : "Activate"}
                        className="p-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
                      >
                        <Power className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => openEdit(e)}
                        className="p-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => deleteEmployee(e._id)}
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
      </SurfaceCard>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Edit Employee Account" : "Create Employee Account"}
      >
        {error && (
          <div className="mb-3 p-3 rounded-xl bg-rose-50 text-rose-700 text-xs font-bold">
            {error}
          </div>
        )}
        <form onSubmit={saveEmployee} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              required
              placeholder="Full Name *"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
            />
            <input
              required
              type="email"
              disabled={Boolean(editing)}
              placeholder="Email *"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm disabled:bg-slate-100"
            />
            <input
              required
              placeholder="Phone Number *"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
            />
            <input
              type="password"
              required={!editing}
              placeholder={
                editing ? "New Password (leave blank to keep)" : "Password *"
              }
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
            />
            <select
              value={form.role}
              onChange={(e) =>
                setForm({
                  ...form,
                  role: e.target.value as "admin" | "employee",
                })
              }
              className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
            >
              <option value="employee">Employee</option>
              <option value="admin">Admin</option>
            </select>
            <input
              placeholder="Designation"
              value={form.designation}
              onChange={(e) =>
                setForm({ ...form, designation: e.target.value })
              }
              className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
            />
            <div>
              <label className="text-[11px] font-bold text-slate-500">
                Shift Start
              </label>
              <input
                type="time"
                value={form.shiftStart}
                onChange={(e) =>
                  setForm({ ...form, shiftStart: e.target.value })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold text-slate-500">
                Shift End
              </label>
              <input
                type="time"
                value={form.shiftEnd}
                onChange={(e) => setForm({ ...form, shiftEnd: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end pt-2">
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-bold"
            >
              {editing ? "Update Employee" : "Create Account"}
            </button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
