"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  Lock,
  Mail,
  Eye,
  EyeOff,
  ArrowRight,
  PhoneCall,
  MapPinCheck,
  FileSpreadsheet,
} from "lucide-react";
import { api, UserProfile } from "@/lib/client-api";
import { useAuth } from "@/components/AuthProvider";

export default function LoginPage() {
  const router = useRouter();
  const { user, refreshAuth, setUser } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    try {
      const saved = localStorage.getItem("crm_remember_email");
      if (saved) setEmail(saved);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (user) {
      router.replace("/dashboard");
    }
  }, [user, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await api.post<{ user: UserProfile; token: string }>(
        "/api/auth/login",
        { email, password, rememberMe }
      );
      try {
        if (rememberMe) {
          localStorage.setItem("crm_remember_email", email.trim());
        } else {
          localStorage.removeItem("crm_remember_email");
        }
      } catch {
        // ignore
      }
      setUser(res.user);
      await refreshAuth();
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-soft-mesh flex items-center justify-center p-4 sm:p-8">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        {/* Left Airy Showcase */}
        <div className="hidden lg:flex lg:col-span-6 flex-col justify-between p-8 space-y-8">
          <div className="flex items-center gap-3.5">
            <div className="h-16 rounded-2xl bg-white shadow-sm border border-slate-200/70 overflow-hidden shrink-0">
              <img
                src="/company-logo.jpg"
                alt="Fycle Groww Pvt Ltd"
                className="h-full w-auto object-cover"
              />
            </div>
            <div>
              <p className="text-base font-bold text-[#141b2d]">
                Fycle Groww Pvt Ltd
              </p>
              <p className="text-xs text-slate-500">
                CRM & Calling Operations Suite
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white shadow-2xs text-xs font-semibold text-[#4C5CE5]">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              60,000+ Monthly Leads Ready
            </div>
            <h2 className="text-3xl xl:text-4xl font-bold text-[#141b2d] tracking-tight leading-tight">
              Calm, fast workspace for calling teams & disbursements.
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Manage lead allocations, shift swaps, Cloudinary call recordings,
              and 10m–20m GPS attendance from one unified dashboard.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3">
            {[
              { icon: PhoneCall, title: "Call Logs", sub: "Status & follow-up" },
              { icon: MapPinCheck, title: "Geofence", sub: "10m–20m GPS lock" },
              { icon: FileSpreadsheet, title: "Disbursal", sub: "Bank file tracker" },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="bg-white/90 rounded-[22px] p-4 shadow-[0_2px_16px_rgba(20,27,45,0.04)]"
                >
                  <div className="w-8 h-8 rounded-full bg-[#EEF2FF] text-[#4C5CE5] flex items-center justify-center mb-2.5">
                    <Icon className="w-4 h-4" />
                  </div>
                  <p className="text-xs font-bold text-[#141b2d]">{item.title}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">{item.sub}</p>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Sign In Card */}
        <div className="lg:col-span-6">
          <div className="bg-white rounded-[28px] shadow-[0_8px_40px_rgba(20,27,45,0.06)] p-8 sm:p-10 max-w-md mx-auto">
            <div className="mb-7">
              <div className="lg:hidden mb-4 flex items-center gap-3">
                <div className="h-14 rounded-2xl bg-white shadow-xs border border-slate-200/70 overflow-hidden">
                  <img
                    src="/company-logo.jpg"
                    alt="Fycle Groww Pvt Ltd"
                    className="h-full w-auto object-cover"
                  />
                </div>
                <div>
                  <p className="text-sm font-bold text-[#141b2d]">
                    Fycle Groww Pvt Ltd
                  </p>
                  <p className="text-[11px] text-slate-500">
                    CRM & Calling Suite
                  </p>
                </div>
              </div>
              <h1 className="text-2xl font-bold text-[#141b2d] tracking-tight">
                Sign in to Fycle Groww
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                Enter your Admin or Employee credentials
              </p>
            </div>

            {error && (
              <div className="mb-5 px-4 py-3 rounded-2xl bg-[#FDECEC] text-[#D93025] text-xs font-semibold">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@crm.local"
                    className="w-full pl-10 pr-4 py-3 rounded-2xl border border-slate-200 bg-[#F7F9FD] text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#4C5CE5] transition"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPwd ? "text" : "password"}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-10 pr-10 py-3 rounded-2xl border border-slate-200 bg-[#F7F9FD] text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#4C5CE5] transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd(!showPwd)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {showPwd ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 rounded accent-[#4C5CE5]"
                />
                <span>Remember me (Keep me signed in)</span>
              </label>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 rounded-full bg-[#4C5CE5] hover:bg-[#3e4ed6] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-md shadow-[#4C5CE5]/25 transition cursor-pointer"
              >
                {loading ? "Signing In..." : "Sign In"}
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            <div className="mt-6 p-4 rounded-2xl bg-[#F7F9FD] text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
              <span>
                Email: <strong className="text-[#4C5CE5]">admin@crm.local</strong>
              </span>
              <span>
                Pass: <strong className="text-[#4C5CE5]">Admin@123</strong>
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
