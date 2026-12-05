"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutGrid,
  Users,
  PhoneCall,
  Mic,
  ArrowLeftRight,
  RefreshCw,
  FileSpreadsheet,
  MapPinCheck,
  UserCog,
  ClipboardCheck,
  BarChart3,
  Settings,
  LogOut,
  Menu,
  X,
  ChevronDown,
  KeyRound,
  ShieldCheck,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { Modal } from "@/components/Modal";
import { api } from "@/lib/client-api";

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
}

const MAIN_NAV: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutGrid },
  { label: "Candidates & Leads", href: "/candidates", icon: Users },
  { label: "Calling & Follow-ups", href: "/calls", icon: PhoneCall },
  { label: "Call Recordings", href: "/recordings", icon: Mic },
  { label: "File Login & Disbursal", href: "/file-logins", icon: FileSpreadsheet },
  { label: "Attendance & Geofence", href: "/attendance", icon: MapPinCheck },
  { label: "Lead Transfers", href: "/transfers", icon: ArrowLeftRight, adminOnly: true },
  { label: "Swap Shift", href: "/swaps", icon: RefreshCw, adminOnly: true },
  { label: "Employees", href: "/employees", icon: UserCog, adminOnly: true },
  { label: "Meeting & Activity", href: "/employees/activity", icon: ClipboardCheck, adminOnly: true },
  { label: "Login Approvals & Sessions", href: "/sessions", icon: ShieldCheck, adminOnly: true },
  { label: "Reports & Analytics", href: "/reports", icon: BarChart3 },
];

export function AppShell({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, settings, loading, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [pwdOpen, setPwdOpen] = useState(false);
  const [pwdForm, setPwdForm] = useState({ currentPassword: "", newPassword: "" });
  const [pwdMsg, setPwdMsg] = useState("");
  const [pwdErr, setPwdErr] = useState("");
  const [navTooltip, setNavTooltip] = useState<{
    label: string;
    top: number;
    left: number;
  } | null>(null);
  const [pendingSessions, setPendingSessions] = useState<
    Array<{
      _id: string;
      deviceInfo: string;
      employeeId?: { name: string; employeeCode: string; phone?: string };
    }>
  >([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [quickBusyId, setQuickBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!user || user.role !== "admin") return;
    let active = true;
    const poll = async () => {
      try {
        const res = await api.get<{
          pendingCount: number;
          pendingPreview: Array<{
            _id: string;
            deviceInfo: string;
            employeeId?: { name: string; employeeCode: string; phone?: string };
          }>;
        }>("/api/sessions?countOnly=true");
        if (!active) return;
        setPendingCount(res.pendingCount || 0);
        setPendingSessions(res.pendingPreview || []);
      } catch {
        // ignore transient poll failures
      }
    };
    poll();
    const timer = setInterval(poll, 8000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [user]);

  const handleGlobalSessionAction = async (
    id: string,
    action: "approve" | "reject"
  ) => {
    setQuickBusyId(id);
    try {
      await api.patch(`/api/sessions/${id}`, { action });
      setPendingSessions((prev) => prev.filter((p) => p._id !== id));
      setPendingCount((c) => Math.max(0, c - 1));
    } catch {
      // Re-sync pending list if request was already cancelled/processed elsewhere
      try {
        const res = await api.get<{
          pendingCount: number;
          pendingPreview: Array<{
            _id: string;
            deviceInfo: string;
            employeeId?: { name: string; employeeCode: string; phone?: string };
          }>;
        }>("/api/sessions?countOnly=true");
        setPendingCount(res.pendingCount || 0);
        setPendingSessions(res.pendingPreview || []);
      } catch {
        // ignore
      }
    } finally {
      setQuickBusyId(null);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdErr("");
    setPwdMsg("");
    try {
      await api.post("/api/auth/change-password", pwdForm);
      setPwdMsg("Password updated successfully!");
      setPwdForm({ currentPassword: "", newPassword: "" });
    } catch (err) {
      setPwdErr(err instanceof Error ? err.message : "Failed to update password");
    }
  };

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    }
  }, [loading, user, router]);

  if (loading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-white shadow-sm flex items-center justify-center">
            <div className="w-5 h-5 border-3 border-[#4C5CE5] border-t-transparent rounded-full animate-spin" />
          </div>
          <p className="text-xs font-semibold text-slate-500">
            Loading workspace...
          </p>
        </div>
      </div>
    );
  }

  const visibleItems = MAIN_NAV.filter(
    (item) => !item.adminOnly || user.role === "admin"
  );

  return (
    <div className="min-h-screen flex p-2 sm:p-4 gap-3 sm:gap-5 max-w-[1680px] mx-auto">
      {/* Desktop Floating Icon Rail Sidebar (Clinexa-style) */}
      <aside className="hidden lg:flex flex-col items-center justify-between gap-3 w-[64px] shrink-0 sticky top-4 h-[calc(100vh-2rem)] py-1">
        {/* Brand Logo */}
        <Link
          href="/dashboard"
          title={settings?.companyName || "Fycle Groww Pvt Ltd"}
          className="w-12 h-12 shrink-0 rounded-2xl bg-white shadow-[0_2px_14px_rgba(20,27,45,0.05)] overflow-hidden border border-slate-200/60 flex items-center justify-center hover:scale-105 transition"
        >
          <img
            src="/company-icon.png"
            alt={settings?.companyName || "Fycle Groww Pvt Ltd"}
            className="w-full h-full object-cover"
          />
        </Link>

        {/* Scrollable Middle Floating Vertical Pill Navigation */}
        <nav
          onScroll={() => setNavTooltip(null)}
          className="sidebar-scroll flex-1 min-h-0 overflow-y-auto overscroll-contain bg-white rounded-[32px] py-2.5 px-2 shadow-[0_2px_16px_rgba(20,27,45,0.04)] flex flex-col items-center gap-1.5"
        >
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const hasMoreSpecificMatch = MAIN_NAV.some(
              (other) =>
                other.href !== item.href &&
                other.href.startsWith(`${item.href}/`) &&
                pathname.startsWith(other.href)
            );
            const active = hasMoreSpecificMatch
              ? pathname === item.href
              : pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                title={item.label}
                onMouseEnter={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  setNavTooltip({
                    label: item.label,
                    top: rect.top + rect.height / 2,
                    left: rect.right + 12,
                  });
                }}
                onMouseLeave={() => setNavTooltip(null)}
                className={`relative w-10 h-10 shrink-0 rounded-full flex items-center justify-center transition-all ${
                  active
                    ? "bg-[#4C5CE5] text-white shadow-md shadow-[#4C5CE5]/30"
                    : "text-slate-500 hover:bg-[#EEF2FF] hover:text-[#4C5CE5]"
                }`}
              >
                <Icon className="w-[18px] h-[18px]" />
                {item.href === "/sessions" && pendingCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-amber-500 text-white text-[9px] font-bold flex items-center justify-center shadow">
                    {pendingCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* Bottom Floating Utility Pill */}
        <div className="shrink-0 bg-white rounded-[32px] py-2 px-2 shadow-[0_2px_16px_rgba(20,27,45,0.04)] flex flex-col items-center gap-1.5">
          {user.role === "admin" && (
            <Link
              href="/settings"
              title="Settings"
              onMouseEnter={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setNavTooltip({
                  label: "Settings",
                  top: rect.top + rect.height / 2,
                  left: rect.right + 12,
                });
              }}
              onMouseLeave={() => setNavTooltip(null)}
              className={`w-10 h-10 rounded-full flex items-center justify-center transition ${
                pathname === "/settings"
                  ? "bg-[#4C5CE5] text-white shadow-md shadow-[#4C5CE5]/30"
                  : "text-slate-500 hover:bg-[#EEF2FF] hover:text-[#4C5CE5]"
              }`}
            >
              <Settings className="w-[18px] h-[18px]" />
            </Link>
          )}
          <button
            onClick={logout}
            title="Sign Out"
            onMouseEnter={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              setNavTooltip({
                label: "Sign Out",
                top: rect.top + rect.height / 2,
                left: rect.right + 12,
              });
            }}
            onMouseLeave={() => setNavTooltip(null)}
            className="w-10 h-10 rounded-full flex items-center justify-center text-slate-500 hover:bg-rose-50 hover:text-rose-600 transition cursor-pointer"
          >
            <LogOut className="w-[18px] h-[18px]" />
          </button>
        </div>

        {/* Fixed Hover Tooltip outside scroll container so labels never clip */}
        {navTooltip && (
          <div
            style={{ top: navTooltip.top, left: navTooltip.left }}
            className="pointer-events-none fixed z-50 -translate-y-1/2 whitespace-nowrap px-3 py-1.5 rounded-xl bg-[#141b2d] text-white text-xs font-semibold shadow-lg"
          >
            {navTooltip.label}
          </div>
        )}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-72 h-full overflow-y-auto overscroll-contain bg-white p-5 flex flex-col justify-between gap-4 shadow-2xl relative z-10">
            <div>
              <div className="flex items-center justify-between pb-4 mb-4 border-b border-slate-100">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl overflow-hidden border border-slate-200/70 shrink-0">
                    <img
                      src="/company-icon.png"
                      alt={settings?.companyName || "Fycle Groww Pvt Ltd"}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <span className="font-bold text-slate-900 text-sm">
                    {settings?.companyName || "Fycle Groww Pvt Ltd"}
                  </span>
                </div>
                <button
                  onClick={() => setMobileOpen(false)}
                  className="p-1.5 rounded-xl bg-slate-100 text-slate-600"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <nav className="space-y-1">
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  const hasMoreSpecificMatch = MAIN_NAV.some(
                    (other) =>
                      other.href !== item.href &&
                      other.href.startsWith(`${item.href}/`) &&
                      pathname.startsWith(other.href)
                  );
                  const active = hasMoreSpecificMatch
                    ? pathname === item.href
                    : pathname === item.href ||
                      pathname.startsWith(`${item.href}/`);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      className={`flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium transition ${
                        active
                          ? "bg-[#4C5CE5] text-white shadow-sm"
                          : "text-slate-600 hover:bg-[#EEF2FF] hover:text-[#4C5CE5]"
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
                {user.role === "admin" && (
                  <Link
                    href="/settings"
                    onClick={() => setMobileOpen(false)}
                    className={`flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium transition ${
                      pathname === "/settings"
                        ? "bg-[#4C5CE5] text-white shadow-sm"
                        : "text-slate-600 hover:bg-[#EEF2FF] hover:text-[#4C5CE5]"
                    }`}
                  >
                    <Settings className="w-4 h-4" />
                    <span>Settings</span>
                  </Link>
                )}
              </nav>
            </div>
            <button
              onClick={logout}
              className="w-full py-2.5 rounded-2xl bg-rose-50 text-rose-600 text-xs font-bold flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              Sign Out
            </button>
          </div>
          <div
            className="flex-1 bg-slate-900/30 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      )}

      {/* Main Content Canvas */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Airy Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 mb-5 px-1 pt-1">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2.5 rounded-2xl bg-white text-slate-700 shadow-2xs"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="lg:hidden w-9 h-9 rounded-xl overflow-hidden border border-slate-200/70 shadow-2xs shrink-0">
              <img
                src="/company-icon.png"
                alt={settings?.companyName || "Fycle Groww Pvt Ltd"}
                className="w-full h-full object-cover"
              />
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#4C5CE5]">
                {settings?.companyName || "Fycle Groww Pvt Ltd"}
              </p>
              <h1 className="text-xl sm:text-2xl font-bold text-[#141b2d] tracking-tight">
                {title}
              </h1>
              {subtitle && (
                <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {actions}

            {/* Top-Right Profile Pill (matches screenshot) */}
            <div className="relative">
              <button
                onClick={() => setUserMenuOpen((v) => !v)}
                className="flex items-center gap-2.5 bg-white pl-1.5 pr-3.5 py-1.5 rounded-full shadow-[0_2px_12px_rgba(20,27,45,0.04)] hover:shadow-md transition cursor-pointer"
              >
                <div className="w-8 h-8 rounded-full bg-[#1B3A78] text-white text-xs font-bold flex items-center justify-center">
                  {user.name.slice(0, 2).toUpperCase()}
                </div>
                <span className="hidden sm:inline text-xs font-semibold text-slate-800">
                  {user.name}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>

              {userMenuOpen && (
                <div className="absolute right-0 mt-2 w-56 bg-white rounded-2xl shadow-xl border border-slate-100 p-2 z-40">
                  <div className="px-3 py-2 border-b border-slate-100 mb-1">
                    <p className="text-xs font-bold text-slate-900">
                      {user.name}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {user.employeeCode} • {user.role.toUpperCase()}
                    </p>
                  </div>
                  {user.role === "admin" && (
                    <Link
                      href="/settings"
                      onClick={() => setUserMenuOpen(false)}
                      className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-slate-700 hover:bg-[#EEF2FF] hover:text-[#4C5CE5]"
                    >
                      <Settings className="w-3.5 h-3.5" />
                      System Settings
                    </Link>
                  )}
                  <button
                    onClick={() => {
                      setUserMenuOpen(false);
                      setPwdErr("");
                      setPwdMsg("");
                      setPwdOpen(true);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-slate-700 hover:bg-[#EEF2FF] hover:text-[#4C5CE5] cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    Change Password
                  </button>
                  <button
                    onClick={logout}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {user.role === "admin" &&
          pendingCount > 0 &&
          pathname !== "/sessions" &&
          pendingSessions[0] && (
            <div className="mb-4 px-4 py-3 rounded-2xl bg-amber-50 border border-amber-200 shadow-2xs flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-ping shrink-0" />
                <div>
                  <p className="font-bold text-amber-950">
                    Mobile Login Request ({pendingCount} pending):{" "}
                    {pendingSessions[0].employeeId?.name} (
                    {pendingSessions[0].employeeId?.employeeCode})
                  </p>
                  <p className="text-[11px] text-amber-800">
                    {pendingSessions[0].deviceInfo}
                    {pendingSessions[0].employeeId?.phone
                      ? ` • ${pendingSessions[0].employeeId.phone}`
                      : ""}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={quickBusyId === pendingSessions[0]._id}
                  onClick={() =>
                    handleGlobalSessionAction(pendingSessions[0]._id, "approve")
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Approve
                </button>
                <button
                  type="button"
                  disabled={quickBusyId === pendingSessions[0]._id}
                  onClick={() =>
                    handleGlobalSessionAction(pendingSessions[0]._id, "reject")
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-bold cursor-pointer"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Reject
                </button>
                <Link
                  href="/sessions"
                  className="px-3 py-1.5 rounded-xl bg-white border border-amber-200 text-amber-900 hover:bg-amber-100 text-xs font-bold"
                >
                  View All →
                </Link>
              </div>
            </div>
          )}

        <main className="flex-1 min-w-0 pb-6">{children}</main>
      </div>

      <Modal
        open={pwdOpen}
        onClose={() => setPwdOpen(false)}
        title="Change Password"
        subtitle="Update your account login password"
      >
        {pwdErr && (
          <div className="mb-3 p-3 rounded-xl bg-[#FDECEC] text-[#D93025] text-xs font-semibold">
            {pwdErr}
          </div>
        )}
        {pwdMsg && (
          <div className="mb-3 p-3 rounded-xl bg-[#E6F7EA] text-[#1E8E3E] text-xs font-semibold">
            {pwdMsg}
          </div>
        )}
        <form onSubmit={handleChangePassword} className="space-y-3">
          <input
            type="password"
            required
            placeholder="Current Password"
            value={pwdForm.currentPassword}
            onChange={(e) =>
              setPwdForm({ ...pwdForm, currentPassword: e.target.value })
            }
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
          />
          <input
            type="password"
            required
            minLength={6}
            placeholder="New Password (min 6 characters)"
            value={pwdForm.newPassword}
            onChange={(e) =>
              setPwdForm({ ...pwdForm, newPassword: e.target.value })
            }
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
          />
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="submit"
              className="px-5 py-2 rounded-full bg-[#4C5CE5] text-white text-xs font-semibold cursor-pointer"
            >
              Update Password
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
