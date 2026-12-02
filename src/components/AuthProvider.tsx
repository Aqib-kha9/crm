"use client";

import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { api, SystemSettingsData, UserProfile } from "@/lib/client-api";

interface AuthContextValue {
  user: UserProfile | null;
  settings: SystemSettingsData | null;
  loading: boolean;
  refreshAuth: () => Promise<void>;
  setUser: (u: UserProfile | null) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  settings: null,
  loading: true,
  refreshAuth: async () => {},
  setUser: () => {},
  logout: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [settings, setSettings] = useState<SystemSettingsData | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshAuth = useCallback(async () => {
    try {
      const data = await api.get<{
        user: UserProfile;
        settings: SystemSettingsData | null;
      }>("/api/auth/me");
      setUser(data.user);
      setSettings(data.settings);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAuth();
  }, [refreshAuth]);

  const logout = async () => {
    await api.post("/api/auth/logout").catch(() => null);
    setUser(null);
    window.location.href = "/login";
  };

  return (
    <AuthContext.Provider
      value={{ user, settings, loading, refreshAuth, setUser, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
