"use client";

import React, { useEffect, useState, useCallback } from "react";
import { MapPin, Clock, LogIn, LogOut, Edit3, Trash2, ShieldCheck, CalendarCheck2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { Modal } from "@/components/Modal";
import { AvatarInitials, EmptyState, SurfaceCard } from "@/components/UiPrimitives";
import { useAuth } from "@/components/AuthProvider";
import { api, formatDateTime } from "@/lib/client-api";

interface AttendanceRow {
  _id: string;
  dateKey: string;
  employeeId?: { _id: string; name: string; employeeCode: string };
  punchInTime: string;
  punchOutTime?: string | null;
  workingMinutes: number;
  status: string;
  isLate: boolean;
  lateByMinutes: number;
  isEarlyDeparture: boolean;
  earlyByMinutes: number;
  geofenceRadiusApplied: number;
  punchInLocation: { distanceFromOfficeMeters: number; latitude: number; longitude: number };
  punchOutLocation?: { distanceFromOfficeMeters: number } | null;
  notes?: string;
}

interface AttendanceResponse {
  records: AttendanceRow[];
  todayRecord: AttendanceRow | null;
  todayKey: string;
  geofenceConfig: {
    officeLocation: { name: string; latitude: number; longitude: number; address: string };
    geofenceRadiusMeters: number;
    strictGeofence: boolean;
    lateThresholdMinutes: number;
    defaultShiftStart: string;
    defaultShiftEnd: string;
  } | null;
}

export default function AttendancePage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [data, setData] = useState<AttendanceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [punching, setPunching] = useState(false);
  const [monthFilter, setMonthFilter] = useState(
    new Date().toISOString().slice(0, 7)
  );
  const [errorMsg, setErrorMsg] = useState("");
  const [editing, setEditing] = useState<AttendanceRow | null>(null);
  const [editForm, setEditForm] = useState({
    status: "Present",
    isLate: false,
    lateByMinutes: "0",
    notes: "",
  });

  const loadAttendance = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<AttendanceResponse>(
        `/api/attendance?monthKey=${monthFilter}`
      );
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [monthFilter]);

  useEffect(() => {
    loadAttendance();
  }, [loadAttendance]);

  const getCurrentPosition = (): Promise<GeolocationPosition> =>
    new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error("Geolocation is not supported by your browser"));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        resolve,
        (err) => {
          reject(new Error(err.message || "Unable to fetch GPS location"));
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
      );
    });

  const handlePunch = async (type: "in" | "out") => {
    setErrorMsg("");
    setPunching(true);
    try {
      const pos = await getCurrentPosition();
      await api.post(
        type === "in"
          ? "/api/attendance/punch-in"
          : "/api/attendance/punch-out",
        {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracyMeters: Math.round(pos.coords.accuracy || 0),
          isMockLocation: false,
        }
      );
      await loadAttendance();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Attendance failed");
    } finally {
      setPunching(false);
    }
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    await api.patch(`/api/attendance/${editing._id}`, {
      status: editForm.status,
      isLate: editForm.isLate,
      lateByMinutes: Number(editForm.lateByMinutes || 0),
      notes: editForm.notes,
    });
    setEditing(null);
    loadAttendance();
  };

  const deleteAttendance = async (id: string) => {
    if (!confirm("Delete this attendance record?")) return;
    await api.delete(`/api/attendance/${id}`);
    loadAttendance();
  };

  const today = data?.todayRecord;
  const cfg = data?.geofenceConfig;

  return (
    <AppShell
      title="Attendance & Geofencing"
      subtitle={`Permitted radius: ${cfg?.geofenceRadiusMeters ?? 20}m • Late threshold: ${cfg?.lateThresholdMinutes ?? 10} mins`}
    >
      {errorMsg && (
        <div className="mb-5 p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-semibold">
          {errorMsg}
        </div>
      )}

      {/* Airy Geofence Punch Card (Clinexa Light Aesthetic) */}
      <SurfaceCard className="p-6 sm:p-7 mb-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="flex items-start gap-4">
          <div className="w-14 h-14 rounded-2xl bg-[#EEF2FF] flex items-center justify-center shrink-0">
            <MapPin className="w-7 h-7 text-[#4C5CE5]" />
          </div>
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#4C5CE5]">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              {cfg?.officeLocation.name || "Office"} • Radius{" "}
              {cfg?.geofenceRadiusMeters ?? 20}m
            </div>
            <h2 className="text-xl font-bold text-[#141b2d]">
              Today&apos;s Attendance ({data?.todayKey || "Today"})
            </h2>
            {today ? (
              <div className="text-xs sm:text-sm text-slate-600 flex flex-wrap items-center gap-3 pt-1">
                <StatusBadge status={today.status} />
                <span>Punch In: {formatDateTime(today.punchInTime)}</span>
                {today.punchOutTime && (
                  <span>Punch Out: {formatDateTime(today.punchOutTime)}</span>
                )}
                <span className="text-[#4C5CE5] font-semibold">
                  ({today.punchInLocation.distanceFromOfficeMeters}m from office)
                </span>
              </div>
            ) : (
              <p className="text-xs sm:text-sm text-slate-500">
                Shift starts at <strong>{cfg?.defaultShiftStart || "09:30"}</strong>{" "}
                (Late after {cfg?.lateThresholdMinutes ?? 10} mins). Verify GPS to
                punch in.
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          {!today && (
            <button
              disabled={punching}
              onClick={() => handlePunch("in")}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[#4C5CE5] hover:bg-[#3e4ed6] disabled:opacity-50 text-white text-sm font-semibold shadow-md shadow-[#4C5CE5]/25 transition cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              {punching ? "Verifying GPS..." : "Punch In Now"}
            </button>
          )}
          {today && !today.punchOutTime && (
            <button
              disabled={punching}
              onClick={() => handlePunch("out")}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[#D93025] hover:bg-rose-700 disabled:opacity-50 text-white text-sm font-semibold shadow-md shadow-rose-500/20 transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              {punching ? "Verifying GPS..." : "Punch Out Now"}
            </button>
          )}
          {today?.punchOutTime && (
            <div className="inline-flex items-center gap-2 px-5 py-3 rounded-full bg-[#E6F7EA] text-[#1E8E3E] text-sm font-bold">
              <Clock className="w-4 h-4" />
              Worked {Math.floor(today.workingMinutes / 60)}h{" "}
              {today.workingMinutes % 60}m
            </div>
          )}
        </div>
      </SurfaceCard>

      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-bold text-slate-900">
          Monthly Attendance Sheet
        </h3>
        <input
          type="month"
          value={monthFilter}
          onChange={(e) => setMonthFilter(e.target.value)}
          className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold shadow-2xs"
        />
      </div>

      <SurfaceCard className="overflow-x-auto">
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
              {isAdmin && <th className="py-3.5 px-5 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-slate-400 text-xs">
                  Loading attendance logs...
                </td>
              </tr>
            ) : (data?.records || []).length === 0 ? (
              <tr>
                <td colSpan={8}>
                  <EmptyState
                    icon={CalendarCheck2}
                    title="No attendance logs"
                    description="Records will appear here once employees punch in for this month."
                  />
                </td>
              </tr>
            ) : (
              data?.records.map((r) => (
                <tr key={r._id} className="hover:bg-slate-50/70">
                  <td className="py-3.5 px-5 font-mono text-xs font-bold text-slate-800">
                    {r.dateKey}
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="flex items-center gap-2.5">
                      <AvatarInitials
                        name={r.employeeId?.name || user?.name || "E"}
                        size="sm"
                      />
                      <div>
                        <p className="font-bold text-xs text-slate-900">
                          {r.employeeId?.name || user?.name}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {r.employeeId?.employeeCode}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-xs">
                    <p>{formatDateTime(r.punchInTime)}</p>
                    {r.isLate && (
                      <p className="text-amber-600 font-bold">
                        Late by {r.lateByMinutes}m
                      </p>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-xs">
                    {r.punchOutTime ? formatDateTime(r.punchOutTime) : "—"}
                    {r.isEarlyDeparture && (
                      <p className="text-rose-600 font-semibold">
                        Early by {r.earlyByMinutes}m
                      </p>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-xs font-bold tabular-nums">
                    {Math.floor(r.workingMinutes / 60)}h {r.workingMinutes % 60}
                    m
                  </td>
                  <td className="py-3.5 px-4 text-xs text-slate-600 tabular-nums">
                    {r.punchInLocation.distanceFromOfficeMeters}m /{" "}
                    {r.geofenceRadiusApplied}m
                  </td>
                  <td className="py-3.5 px-4">
                    <StatusBadge status={r.status} />
                  </td>
                  {isAdmin && (
                    <td className="py-3.5 px-5">
                      <div className="flex justify-end gap-1.5">
                        <button
                          onClick={() => {
                            setEditing(r);
                            setEditForm({
                              status: r.status,
                              isLate: r.isLate,
                              lateByMinutes: String(r.lateByMinutes || 0),
                              notes: r.notes || "",
                            });
                          }}
                          className="p-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => deleteAttendance(r._id)}
                          className="p-2 rounded-xl bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </SurfaceCard>

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title="Regularize Attendance"
      >
        <form onSubmit={saveEdit} className="space-y-4">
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
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={editForm.isLate}
              onChange={(e) =>
                setEditForm({ ...editForm, isLate: e.target.checked })
              }
            />
            Mark as Late Arrival
          </label>
          <input
            type="number"
            min={0}
            value={editForm.lateByMinutes}
            onChange={(e) =>
              setEditForm({ ...editForm, lateByMinutes: e.target.value })
            }
            placeholder="Late minutes"
            className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
          />
          <textarea
            rows={2}
            value={editForm.notes}
            onChange={(e) =>
              setEditForm({ ...editForm, notes: e.target.value })
            }
            placeholder="Admin regularization note"
            className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
          />
          <div className="flex justify-end">
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-indigo-600 text-white text-sm font-bold"
            >
              Save Changes
            </button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
