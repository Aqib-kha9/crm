"use client";

import React, { useEffect, useState } from "react";
import { MapPin, Save } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { api, SystemSettingsData } from "@/lib/client-api";
import { useAuth } from "@/components/AuthProvider";

export default function SettingsPage() {
  const { refreshAuth } = useAuth();
  const [form, setForm] = useState<SystemSettingsData | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    api.get<SystemSettingsData>("/api/settings").then(setForm);
  }, []);

  const detectOfficeLocation = () => {
    if (!navigator.geolocation || !form) return;
    setErrorMsg("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm({
          ...form,
          officeLocation: {
            ...form.officeLocation,
            latitude: Number(pos.coords.latitude.toFixed(6)),
            longitude: Number(pos.coords.longitude.toFixed(6)),
          },
        });
      },
      (err) => {
        setErrorMsg(err.message || "Unable to fetch browser GPS coordinates");
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    setSavedMsg("");
    setErrorMsg("");
    try {
      const updated = await api.patch<SystemSettingsData>("/api/settings", {
        companyName: form.companyName,
        officeLocation: form.officeLocation,
        geofenceRadiusMeters: Number(form.geofenceRadiusMeters),
        strictGeofence: form.strictGeofence,
        blockMockLocation: form.blockMockLocation,
        lateThresholdMinutes: Number(form.lateThresholdMinutes),
        defaultShiftStart: form.defaultShiftStart,
        defaultShiftEnd: form.defaultShiftEnd,
        maxEmployeeAccounts: Number(form.maxEmployeeAccounts),
        allowEmployeeRecordingAccess: form.allowEmployeeRecordingAccess,
      });
      setForm(updated);
      await refreshAuth();
      setSavedMsg("Settings saved successfully!");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppShell
      title="System & Geofence Settings"
      subtitle="Configure office coordinates, 10m/20m geofence radius, 10m/15m late rules and employee quotas"
    >
      {!form ? (
        <div className="p-10 text-center text-slate-400">
          Loading settings...
        </div>
      ) : (
        <form
          onSubmit={handleSave}
          className="max-w-3xl bg-white rounded-[24px] shadow-[0_2px_18px_rgba(20,27,45,0.04)] p-6 sm:p-8 space-y-6"
        >
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
              {errorMsg}
            </div>
          )}
          {savedMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold">
              {savedMsg}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Company / CRM Name
              </label>
              <input
                value={form.companyName}
                onChange={(e) =>
                  setForm({ ...form, companyName: e.target.value })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Office Name
              </label>
              <input
                value={form.officeLocation.name}
                onChange={(e) =>
                  setForm({
                    ...form,
                    officeLocation: {
                      ...form.officeLocation,
                      name: e.target.value,
                    },
                  })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Max Employee Accounts (SOW Default: 15)
              </label>
              <input
                type="number"
                min={1}
                value={form.maxEmployeeAccounts}
                onChange={(e) =>
                  setForm({
                    ...form,
                    maxEmployeeAccounts: Number(e.target.value),
                  })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Office Latitude
              </label>
              <input
                type="number"
                step="any"
                value={form.officeLocation.latitude}
                onChange={(e) =>
                  setForm({
                    ...form,
                    officeLocation: {
                      ...form.officeLocation,
                      latitude: Number(e.target.value),
                    },
                  })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Office Longitude
              </label>
              <div className="flex gap-2">
                <input
                  type="number"
                  step="any"
                  value={form.officeLocation.longitude}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      officeLocation: {
                        ...form.officeLocation,
                        longitude: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
                <button
                  type="button"
                  onClick={detectOfficeLocation}
                  className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold shrink-0 inline-flex items-center gap-1"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  Use Mine
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Geofence Radius (Meters)
              </label>
              <div className="flex gap-2">
                {[10, 20, 50, 100].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() =>
                      setForm({ ...form, geofenceRadiusMeters: r })
                    }
                    className={`px-3 py-2 rounded-xl text-xs font-semibold border ${
                      form.geofenceRadiusMeters === r
                        ? "bg-indigo-600 text-white border-indigo-600"
                        : "bg-white text-slate-700 border-slate-300"
                    }`}
                  >
                    {r}m
                  </button>
                ))}
                <input
                  type="number"
                  min={5}
                  value={form.geofenceRadiusMeters}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      geofenceRadiusMeters: Number(e.target.value),
                    })
                  }
                  className="w-20 px-2 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Late Attendance Threshold (Minutes)
              </label>
              <div className="flex gap-2">
                {[10, 15].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() =>
                      setForm({ ...form, lateThresholdMinutes: m })
                    }
                    className={`px-3 py-2 rounded-xl text-xs font-semibold border ${
                      form.lateThresholdMinutes === m
                        ? "bg-indigo-600 text-white border-indigo-600"
                        : "bg-white text-slate-700 border-slate-300"
                    }`}
                  >
                    {m} min
                  </button>
                ))}
                <input
                  type="number"
                  min={1}
                  value={form.lateThresholdMinutes}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      lateThresholdMinutes: Number(e.target.value),
                    })
                  }
                  className="w-20 px-2 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Default Shift Start
              </label>
              <input
                type="time"
                value={form.defaultShiftStart}
                onChange={(e) =>
                  setForm({ ...form, defaultShiftStart: e.target.value })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Default Shift End
              </label>
              <input
                type="time"
                value={form.defaultShiftEnd}
                onChange={(e) =>
                  setForm({ ...form, defaultShiftEnd: e.target.value })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-slate-100 text-sm">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.strictGeofence}
                onChange={(e) =>
                  setForm({ ...form, strictGeofence: e.target.checked })
                }
              />
              <span>
                Strict Geofencing (Reject attendance outside radius)
              </span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.blockMockLocation}
                onChange={(e) =>
                  setForm({ ...form, blockMockLocation: e.target.checked })
                }
              />
              <span>
                Block Fake GPS / Mock Locations (Verified by Flutter Native App)
              </span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.allowEmployeeRecordingAccess}
                onChange={(e) =>
                  setForm({
                    ...form,
                    allowEmployeeRecordingAccess: e.target.checked,
                  })
                }
              />
              <span>
                Allow Employees to view & playback their own call recordings
              </span>
            </label>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold"
            >
              <Save className="w-4 h-4" />
              {saving ? "Saving..." : "Save Configuration"}
            </button>
          </div>
        </form>
      )}
    </AppShell>
  );
}
