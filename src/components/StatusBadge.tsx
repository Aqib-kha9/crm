import React from "react";

const COLOR_MAP: Record<string, string> = {
  New: "bg-[#EEF2FF] text-[#4C5CE5]",
  Received: "bg-[#E6F7EA] text-[#1E8E3E]",
  "Not Received": "bg-[#FDECEC] text-[#D93025]",
  Busy: "bg-[#FFF4E0] text-[#B06000]",
  "Switched Off": "bg-[#FFEFE6] text-[#C54B12]",
  "Call Back": "bg-[#E5F4FD] text-[#0B6FB5]",
  Interested: "bg-[#EAEFFE] text-[#4C5CE5]",
  "Not Interested": "bg-[#F1F3F7] text-[#5F697D]",
  "File Logged In": "bg-[#F0EBFE] text-[#6B46C1]",
  Disbursed: "bg-[#DCFCE7] text-[#15803D]",
  "Logged In": "bg-[#E5F4FD] text-[#0B6FB5]",
  "Under Process": "bg-[#FFF4E0] text-[#B06000]",
  "Query Raised": "bg-[#FFEFE6] text-[#C54B12]",
  Approved: "bg-[#E6F7EA] text-[#1E8E3E]",
  Rejected: "bg-[#FDECEC] text-[#D93025]",
  Pending: "bg-[#F1F3F7] text-[#5F697D]",
  "Partially Disbursed": "bg-[#E3F7F4] text-[#0F766E]",
  Cancelled: "bg-[#FDECEC] text-[#D93025]",
  Present: "bg-[#E6F7EA] text-[#1E8E3E]",
  Late: "bg-[#FFF4E0] text-[#B06000]",
  "Half Day": "bg-[#FFEFE6] text-[#C54B12]",
  Absent: "bg-[#FDECEC] text-[#D93025]",
  completed: "bg-[#E6F7EA] text-[#1E8E3E]",
  reversed: "bg-[#FDECEC] text-[#D93025]",
  partial: "bg-[#FFF4E0] text-[#B06000]",
  failed: "bg-[#FDECEC] text-[#D93025]",
  pending: "bg-[#FFF4E0] text-[#B06000]",
  active: "bg-[#E6F7EA] text-[#1E8E3E]",
  rejected: "bg-[#FDECEC] text-[#D93025]",
  logged_out: "bg-[#F1F3F7] text-[#5F697D]",
  force_logged_out: "bg-[#FFEFE6] text-[#C54B12]",
  expired: "bg-[#F1F3F7] text-[#64748B]",
};

export function StatusBadge({ status }: { status?: string }) {
  const label = status || "Unknown";
  const cls = COLOR_MAP[label] || "bg-[#F1F3F7] text-[#5F697D]";
  return (
    <span
      className={`inline-flex items-center px-3 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap ${cls}`}
    >
      {label}
    </span>
  );
}
