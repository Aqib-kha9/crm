export interface UserProfile {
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
}

export interface SystemSettingsData {
  _id?: string;
  companyName: string;
  officeLocation: {
    name: string;
    address: string;
    latitude: number;
    longitude: number;
  };
  geofenceRadiusMeters: number;
  strictGeofence: boolean;
  blockMockLocation: boolean;
  lateThresholdMinutes: number;
  defaultShiftStart: string;
  defaultShiftEnd: string;
  timezoneOffsetMinutes: number;
  maxEmployeeAccounts: number;
  allowEmployeeRecordingAccess: boolean;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

async function request<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    credentials: "include",
  });

  const json = (await res.json()) as ApiResponse<T>;
  if (!res.ok || !json.success) {
    throw new Error(json.error || `Request failed (${res.status})`);
  }
  return json.data as T;
}

export const api = {
  get: <T>(url: string) => request<T>(url, { method: "GET" }),
  post: <T>(url: string, body?: unknown) =>
    request<T>(url, {
      method: "POST",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  patch: <T>(url: string, body?: unknown) =>
    request<T>(url, {
      method: "PATCH",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  delete: <T>(url: string, body?: unknown) =>
    request<T>(url, {
      method: "DELETE",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
};

export interface CloudinarySignature {
  timestamp: number;
  signature: string;
  folder: string;
  cloudName: string;
  apiKey: string;
}

export async function uploadAudioToCloudinary(file: File): Promise<{
  secureUrl: string;
  publicId: string;
  duration: number;
  bytes: number;
}> {
  const sig = await api.post<CloudinarySignature>("/api/recordings/signature");

  const formData = new FormData();
  formData.append("file", file);
  formData.append("api_key", sig.apiKey);
  formData.append("timestamp", String(sig.timestamp));
  formData.append("signature", sig.signature);
  formData.append("folder", sig.folder);

  // Cloudinary uses video resource_type for audio files
  const uploadRes = await fetch(
    `https://api.cloudinary.com/v1_1/${sig.cloudName}/video/upload`,
    {
      method: "POST",
      body: formData,
    }
  );
  const data = await uploadRes.json();
  if (!uploadRes.ok || data.error) {
    throw new Error(data.error?.message || "Cloudinary audio upload failed");
  }

  return {
    secureUrl: data.secure_url,
    publicId: data.public_id,
    duration: Math.round(Number(data.duration || 0)),
    bytes: Number(data.bytes || file.size),
  };
}

export function formatCurrencyINR(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount || 0);
}

export function formatDateTime(dateInput?: string | Date | null): string {
  if (!dateInput) return "—";
  return new Date(dateInput).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function exportToCsv(filename: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const csvLines = [
    headers.join(","),
    ...rows.map((row) =>
      headers
        .map((h) => {
          const val = String(row[h] ?? "").replace(/"/g, '""');
          return `"${val}"`;
        })
        .join(",")
    ),
  ];
  const blob = new Blob([csvLines.join("\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
