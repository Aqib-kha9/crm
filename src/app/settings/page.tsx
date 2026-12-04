"use client";

import React, { useEffect, useState, useMemo, useCallback } from "react";
import Link from "next/link";
import {
  MapPin,
  Save,
  Building2,
  Clock,
  ShieldCheck,
  Users,
  Navigation,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  Compass,
  Mic,
  Crosshair,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { SurfaceCard } from "@/components/UiPrimitives";
import { api, SystemSettingsData, formatDateTime } from "@/lib/client-api";
import { useAuth } from "@/components/AuthProvider";

interface SettingsWithMeta extends SystemSettingsData {
  updatedAt?: string;
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function parseShiftStats(start: string, end: string, lateMin: number) {
  const [sh, sm] = (start || "09:30").split(":").map(Number);
  const [eh, em] = (end || "18:30").split(":").map(Number);
  if ([sh, sm, eh, em].some((x) => Number.isNaN(x))) {
    return { durationText: "—", cutoffText: "—" };
  }
  const startTotal = sh * 60 + sm;
  let endTotal = eh * 60 + em;
  if (endTotal < startTotal) endTotal += 24 * 60;
  const diff = endTotal - startTotal;
  const cutoffTotal = (startTotal + (lateMin || 0)) % (24 * 60);
  const ch = Math.floor(cutoffTotal / 60);
  const cm = cutoffTotal % 60;
  const ampm = ch >= 12 ? "PM" : "AM";
  const h12 = ch % 12 === 0 ? 12 : ch % 12;
  return {
    durationText: `${Math.floor(diff / 60)}h ${diff % 60}m`,
    cutoffText: `${String(h12).padStart(2, "0")}:${String(cm).padStart(2, "0")} ${ampm}`,
  };
}

function parseCoordsInput(raw: string): { lat: number; lng: number } | null {
  const text = raw.trim();
  if (!text) return null;
  // Matches Google Maps @lat,lng or q=lat,lng or plain "lat, lng"
  const match = text.match(/(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  ) {
    return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
  }
  return null;
}

export default function SettingsPage() {
  const { user, refreshAuth } = useAuth();
  const isAdmin = user?.role === "admin";

  const [initialForm, setInitialForm] = useState<SettingsWithMeta | null>(null);
  const [form, setForm] = useState<SettingsWithMeta | null>(null);
  const [employeeCount, setEmployeeCount] = useState(0);

  const [coordsPaste, setCoordsPaste] = useState("");
  const [gpsBusy, setGpsBusy] = useState(false);
  const [distanceTest, setDistanceTest] = useState<{
    meters: number;
    accuracy: number;
    lat: number;
    lng: number;
    inside: boolean;
  } | null>(null);

  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const loadData = useCallback(async () => {
    try {
      const [settingsRes, empRes] = await Promise.all([
        api.get<SettingsWithMeta>("/api/settings"),
        api.get<{ employees: Array<{ _id: string }> }>(
          "/api/employees?role=employee"
        ),
      ]);
      setForm(settingsRes);
      setInitialForm(settingsRes);
      setEmployeeCount(empRes.employees?.length || 0);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load settings");
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const isDirty = useMemo(() => {
    if (!form || !initialForm) return false;
    return JSON.stringify(form) !== JSON.stringify(initialForm);
  }, [form, initialForm]);

  const shiftStats = useMemo(
    () =>
      form
        ? parseShiftStats(
            form.defaultShiftStart,
            form.defaultShiftEnd,
            form.lateThresholdMinutes
          )
        : { durationText: "—", cutoffText: "—" },
    [form]
  );

  const detectOfficeLocation = () => {
    if (!navigator.geolocation || !form) {
      setErrorMsg("Geolocation is not supported by this browser.");
      return;
    }
    setErrorMsg("");
    setGpsBusy(true);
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
        setGpsBusy(false);
      },
      (err) => {
        setGpsBusy(false);
        setErrorMsg(err.message || "Unable to fetch browser GPS coordinates");
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const runDistanceCheck = () => {
    if (!navigator.geolocation || !form) {
      setErrorMsg("Geolocation is not supported by this browser.");
      return;
    }
    setErrorMsg("");
    setGpsBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const meters = haversineMeters(
          pos.coords.latitude,
          pos.coords.longitude,
          form.officeLocation.latitude,
          form.officeLocation.longitude
        );
        setDistanceTest({
          meters: Number(meters.toFixed(1)),
          accuracy: Math.round(pos.coords.accuracy || 0),
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          inside: meters <= form.geofenceRadiusMeters,
        });
        setGpsBusy(false);
      },
      (err) => {
        setGpsBusy(false);
        setErrorMsg(err.message || "Failed to read current GPS for distance test");
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const applyPastedCoords = () => {
    if (!form) return;
    const parsed = parseCoordsInput(coordsPaste);
    if (!parsed) {
      setErrorMsg(
        "Could not detect coordinates. Paste '22.751678, 75.894574' or a Google Maps URL."
      );
      return;
    }
    setErrorMsg("");
    setForm({
      ...form,
      officeLocation: {
        ...form.officeLocation,
        latitude: parsed.lat,
        longitude: parsed.lng,
      },
    });
    setCoordsPaste("");
  };

  const handleReset = () => {
    if (initialForm) {
      setForm(initialForm);
      setErrorMsg("");
      setSavedMsg("");
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    setSavedMsg("");
    setErrorMsg("");
    try {
      const updated = await api.patch<SettingsWithMeta>("/api/settings", {
        companyName: form.companyName.trim(),
        officeLocation: {
          name: form.officeLocation.name.trim() || "Head Office",
          address: (form.officeLocation.address || "").trim(),
          latitude: Number(form.officeLocation.latitude),
          longitude: Number(form.officeLocation.longitude),
        },
        geofenceRadiusMeters: Number(form.geofenceRadiusMeters),
        strictGeofence: form.strictGeofence,
        blockMockLocation: form.blockMockLocation,
        lateThresholdMinutes: Number(form.lateThresholdMinutes),
        defaultShiftStart: form.defaultShiftStart,
        defaultShiftEnd: form.defaultShiftEnd,
        timezoneOffsetMinutes: Number(form.timezoneOffsetMinutes ?? 330),
        maxEmployeeAccounts: Number(form.maxEmployeeAccounts),
        allowEmployeeRecordingAccess: form.allowEmployeeRecordingAccess,
      });
      setForm(updated);
      setInitialForm(updated);
      await refreshAuth();
      setSavedMsg("All system & geofence policies saved successfully!");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  };

  if (user && !isAdmin) {
    return (
      <AppShell title="System & Geofence Settings" subtitle="Admin access required">
        <SurfaceCard className="p-10 text-center">
          <p className="text-sm font-semibold text-slate-700">
            Only administrators can modify system, geofence, and attendance settings.
          </p>
        </SurfaceCard>
      </AppShell>
    );
  }

  const quotaPct = form
    ? Math.min(100, Math.round((employeeCount / Math.max(1, form.maxEmployeeAccounts)) * 100))
    : 0;

  return (
    <AppShell
      title="System & Geofence Settings"
      subtitle="Configure office GPS pin, geofence radius, shift & late policies, team quota, and mobile security"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {isDirty && (
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold shadow-2xs cursor-pointer transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Discard Changes
            </button>
          )}
          <Link
            href="/attendance"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white hover:bg-[#EEF2FF] text-[#4C5CE5] text-xs font-bold shadow-2xs transition"
          >
            <Compass className="w-3.5 h-3.5" />
            Attendance Monitor
          </Link>
        </div>
      }
    >
      {!form ? (
        <SurfaceCard className="p-12 text-center text-slate-400 text-xs">
          Loading system configuration...
        </SurfaceCard>
      ) : (
        <form onSubmit={handleSave} className="space-y-5">
          {/* Top Live Policy Snapshot Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)] border border-white">
              <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
                <span>Office Geofence</span>
                <MapPin className="w-4 h-4 text-[#4C5CE5]" />
              </div>
              <p className="text-xl font-bold text-[#141b2d] mt-1.5 tabular-nums">
                {form.geofenceRadiusMeters}m Radius
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                {form.officeLocation.name} •{" "}
                <strong className={form.strictGeofence ? "text-emerald-700" : "text-amber-700"}>
                  {form.strictGeofence ? "Strict ON" : "Soft Mode"}
                </strong>
              </p>
            </div>

            <div className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)] border border-white">
              <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
                <span>Shift & Late Cutoff</span>
                <Clock className="w-4 h-4 text-violet-600" />
              </div>
              <p className="text-xl font-bold text-[#141b2d] mt-1.5 tabular-nums">
                {form.defaultShiftStart} – {form.defaultShiftEnd}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {shiftStats.durationText} • Late after{" "}
                <strong className="text-amber-700">{shiftStats.cutoffText}</strong>
              </p>
            </div>

            <div className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)] border border-white">
              <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
                <span>Agent Quota Usage</span>
                <Users className="w-4 h-4 text-emerald-600" />
              </div>
              <p className="text-xl font-bold text-[#141b2d] mt-1.5 tabular-nums">
                {employeeCount} / {form.maxEmployeeAccounts}
              </p>
              <div className="w-full h-1.5 bg-slate-100 rounded-full mt-2 overflow-hidden">
                <div
                  className="h-full bg-[#4C5CE5] rounded-full"
                  style={{ width: `${quotaPct}%` }}
                />
              </div>
            </div>

            <div className="p-4 rounded-[22px] bg-white shadow-[0_2px_12px_rgba(20,27,45,0.03)] border border-white">
              <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
                <span>Mobile Security</span>
                <ShieldCheck className="w-4 h-4 text-amber-600" />
              </div>
              <p className="text-xl font-bold text-[#141b2d] mt-1.5">
                {form.blockMockLocation ? "Mock GPS Blocked" : "Mock GPS Allowed"}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1">
                <Mic className="w-3 h-3" />
                Recordings:{" "}
                <strong>{form.allowEmployeeRecordingAccess ? "Visible" : "Hidden"}</strong>
              </p>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {errorMsg}
            </div>
          )}
          {savedMsg && (
            <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {savedMsg}
            </div>
          )}

          {/* Section 1: Organization & Quota */}
          <SurfaceCard className="p-6">
            <div className="flex items-center gap-2.5 mb-4 pb-3 border-b border-slate-100">
              <div className="w-9 h-9 rounded-xl bg-[#EEF2FF] text-[#4C5CE5] flex items-center justify-center">
                <Building2 className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-[#141b2d]">
                  Organization & Account Licensing
                </h2>
                <p className="text-xs text-slate-500">
                  Company branding, timezone alignment, and calling team seat limit
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  Company / CRM Name
                </label>
                <input
                  required
                  value={form.companyName}
                  onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-semibold text-slate-900"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  Timezone Offset
                </label>
                <select
                  value={form.timezoneOffsetMinutes ?? 330}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      timezoneOffsetMinutes: Number(e.target.value),
                    })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-semibold text-slate-900"
                >
                  <option value={330}>India Standard Time (IST +05:30)</option>
                  <option value={240}>UAE / Dubai (GST +04:00)</option>
                  <option value={0}>UTC (+00:00)</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  Max Employee Accounts ({employeeCount} active now)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={form.maxEmployeeAccounts}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        maxEmployeeAccounts: Number(e.target.value),
                      })
                    }
                    className="w-24 px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-slate-900"
                  />
                  <div className="flex gap-1">
                    {[15, 25, 50, 100].map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => setForm({ ...form, maxEmployeeAccounts: q })}
                        className={`px-2.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition ${
                          form.maxEmployeeAccounts === q
                            ? "bg-[#4C5CE5] text-white"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                        }`}
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
                {form.maxEmployeeAccounts < employeeCount && (
                  <p className="text-[11px] text-amber-700 font-semibold mt-1">
                    Note: Currently {employeeCount} employees exist (new creations blocked until increased).
                  </p>
                )}
              </div>
            </div>
          </SurfaceCard>

          {/* Section 2: Office Coordinates, Address & Live Geofence Pin */}
          <SurfaceCard className="p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
                  <MapPin className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-[#141b2d]">
                    Office Location & Geofence Perimeter
                  </h2>
                  <p className="text-xs text-slate-500">
                    Set exact office GPS coordinates, full street address, and test live distance
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={gpsBusy}
                  onClick={detectOfficeLocation}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#EEF2FF] hover:bg-indigo-100 text-[#4C5CE5] text-xs font-bold cursor-pointer transition"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  {gpsBusy ? "Locating..." : "Set Office = My GPS"}
                </button>
                <button
                  type="button"
                  disabled={gpsBusy}
                  onClick={runDistanceCheck}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold cursor-pointer transition"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  Test My Distance
                </button>
              </div>
            </div>

            {distanceTest && (
              <div
                className={`mb-4 p-3.5 rounded-2xl border text-xs font-semibold flex flex-wrap items-center justify-between gap-2 ${
                  distanceTest.inside
                    ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                    : "bg-amber-50 border-amber-200 text-amber-800"
                }`}
              >
                <span>
                  Your Current Distance from Office:{" "}
                  <strong>{distanceTest.meters}m</strong> (Permitted:{" "}
                  {form.geofenceRadiusMeters}m • GPS Accuracy ±{distanceTest.accuracy}m) —{" "}
                  <strong>
                    {distanceTest.inside
                      ? "INSIDE GEOFENCE (Punch Allowed)"
                      : "OUTSIDE GEOFENCE"}
                  </strong>
                </span>
                <span className="font-mono text-[11px] opacity-75">
                  Your GPS: {distanceTest.lat}, {distanceTest.lng}
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                      Office Name
                    </label>
                    <input
                      required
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
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-semibold text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                      Quick Paste Coords / Maps URL
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        value={coordsPaste}
                        onChange={(e) => setCoordsPaste(e.target.value)}
                        placeholder="Paste '22.7516, 75.8945' or URL"
                        className="flex-1 px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs"
                      />
                      <button
                        type="button"
                        onClick={applyPastedCoords}
                        className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold cursor-pointer"
                      >
                        Apply
                      </button>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Full Office Street Address
                  </label>
                  <input
                    value={form.officeLocation.address || ""}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        officeLocation: {
                          ...form.officeLocation,
                          address: e.target.value,
                        },
                      })
                    }
                    placeholder="e.g. Floor 3, Tower B, Vijay Nagar, Indore..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                      Office Latitude
                    </label>
                    <input
                      type="number"
                      step="any"
                      required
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
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-mono font-semibold text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                      Office Longitude
                    </label>
                    <input
                      type="number"
                      step="any"
                      required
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
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-mono font-semibold text-slate-900"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Permitted Geofence Radius (Meters)
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {[10, 20, 30, 50, 100, 250].map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setForm({ ...form, geofenceRadiusMeters: r })}
                        className={`px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer transition ${
                          form.geofenceRadiusMeters === r
                            ? "bg-[#4C5CE5] text-white border-[#4C5CE5]"
                            : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        {r}m
                      </button>
                    ))}
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={5}
                        max={5000}
                        value={form.geofenceRadiusMeters}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            geofenceRadiusMeters: Number(e.target.value),
                          })
                        }
                        className="w-24 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-slate-900"
                      />
                      <span className="text-xs text-slate-500 font-semibold">meters</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Column: Live Map Pin Preview */}
              <div className="lg:col-span-5 flex flex-col">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Live Map Pin Verification
                  </span>
                  <a
                    href={`https://www.google.com/maps?q=${form.officeLocation.latitude},${form.officeLocation.longitude}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#4C5CE5] hover:underline"
                  >
                    Open in Google Maps
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <div className="flex-1 min-h-60 rounded-2xl overflow-hidden border border-slate-200 bg-slate-100">
                  <iframe
                    title="Office GPS Location Map"
                    className="w-full h-full min-h-60 border-0"
                    loading="lazy"
                    src={`https://maps.google.com/maps?q=${form.officeLocation.latitude},${form.officeLocation.longitude}&z=17&output=embed`}
                  />
                </div>
              </div>
            </div>
          </SurfaceCard>

          {/* Section 3: Shift & Late Policies + Mobile Security Switches */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <SurfaceCard className="p-6">
              <div className="flex items-center gap-2.5 mb-4 pb-3 border-b border-slate-100">
                <div className="w-9 h-9 rounded-xl bg-violet-50 text-violet-700 flex items-center justify-center">
                  <Clock className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-[#141b2d]">
                    Default Shift & Late Rules
                  </h2>
                  <p className="text-xs text-slate-500">
                    Applies to all staff unless customized per employee
                  </p>
                </div>
              </div>

              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                      Shift Start
                    </label>
                    <input
                      type="time"
                      required
                      value={form.defaultShiftStart}
                      onChange={(e) =>
                        setForm({ ...form, defaultShiftStart: e.target.value })
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                      Shift End
                    </label>
                    <input
                      type="time"
                      required
                      value={form.defaultShiftEnd}
                      onChange={(e) =>
                        setForm({ ...form, defaultShiftEnd: e.target.value })
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-slate-900"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                    Late Attendance Grace Threshold (Minutes)
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {[5, 10, 15, 30].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setForm({ ...form, lateThresholdMinutes: m })}
                        className={`px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer transition ${
                          form.lateThresholdMinutes === m
                            ? "bg-[#4C5CE5] text-white border-[#4C5CE5]"
                            : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        {m} min
                      </button>
                    ))}
                    <input
                      type="number"
                      min={1}
                      max={180}
                      value={form.lateThresholdMinutes}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          lateThresholdMinutes: Number(e.target.value),
                        })
                      }
                      className="w-20 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-slate-900"
                    />
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-[#F8FAFF] border border-indigo-100 text-xs text-slate-700">
                  Shift Duration: <strong>{shiftStats.durationText}</strong> •
                  Employees punching in after{" "}
                  <strong className="text-amber-700">{shiftStats.cutoffText}</strong>{" "}
                  are automatically flagged <strong>Late</strong>.
                </div>
              </div>
            </SurfaceCard>

            <SurfaceCard className="p-6">
              <div className="flex items-center gap-2.5 mb-4 pb-3 border-b border-slate-100">
                <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-[#141b2d]">
                    Mobile App & Security Policies
                  </h2>
                  <p className="text-xs text-slate-500">
                    Real-time rules enforced by Flutter Android App & API
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <ToggleRow
                  checked={form.strictGeofence}
                  onChange={(v) => setForm({ ...form, strictGeofence: v })}
                  title="Strict Geofencing Enforcement"
                  description="Reject mobile punch-in/out attempts outside the permitted meter radius."
                />
                <ToggleRow
                  checked={form.blockMockLocation}
                  onChange={(v) => setForm({ ...form, blockMockLocation: v })}
                  title="Block Fake GPS / Mock Locations"
                  description="Detect and block Android mock location apps during attendance punch."
                />
                <ToggleRow
                  checked={form.allowEmployeeRecordingAccess}
                  onChange={(v) =>
                    setForm({ ...form, allowEmployeeRecordingAccess: v })
                  }
                  title="Allow Employees to Play Own Call Recordings"
                  description="When enabled, agents can review & play back recordings linked to their own calls."
                />
              </div>
            </SurfaceCard>
          </div>

          {/* Save Action Footer */}
          <SurfaceCard className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-500 flex items-center gap-2">
              {isDirty ? (
                <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-bold">
                  Unsaved changes
                </span>
              ) : (
                <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold">
                  All changes saved
                </span>
              )}
              {form.updatedAt && (
                <span>Last updated: {formatDateTime(form.updatedAt)}</span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {isDirty && (
                <button
                  type="button"
                  onClick={handleReset}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Reset
                </button>
              )}
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#4C5CE5] to-violet-600 hover:from-[#3d4cd4] hover:to-violet-700 text-white text-xs font-bold shadow-sm disabled:opacity-50 cursor-pointer transition"
              >
                <Save className="w-4 h-4" />
                {saving ? "Saving Configuration..." : "Save Configuration"}
              </button>
            </div>
          </SurfaceCard>
        </form>
      )}
    </AppShell>
  );
}

function ToggleRow({
  checked,
  onChange,
  title,
  description,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  title: string;
  description: string;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={`w-full text-left p-3.5 rounded-2xl border flex items-center justify-between gap-4 cursor-pointer transition ${
        checked
          ? "bg-[#F8FAFF] border-indigo-200"
          : "bg-slate-50/70 border-slate-200/80 hover:bg-slate-50"
      }`}
    >
      <div>
        <p className="text-xs font-bold text-slate-900">{title}</p>
        <p className="text-[11px] text-slate-500 mt-0.5">{description}</p>
      </div>
      <div
        className={`w-11 h-6 rounded-full p-0.5 transition shrink-0 ${
          checked ? "bg-[#4C5CE5]" : "bg-slate-300"
        }`}
      >
        <div
          className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
            checked ? "translate-x-5" : "translate-x-0"
          }`}
        />
      </div>
    </button>
  );
}
