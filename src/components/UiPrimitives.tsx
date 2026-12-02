import React from "react";

const AVATAR_PALETTES = [
  "bg-[#EAEFFE] text-[#4C5CE5]",
  "bg-[#E6F7EA] text-[#1E8E3E]",
  "bg-[#F0EBFE] text-[#6B46C1]",
  "bg-[#FFF4E0] text-[#B06000]",
  "bg-[#E5F4FD] text-[#0B6FB5]",
  "bg-[#FDECEC] text-[#D93025]",
];

export function AvatarInitials({
  name,
  size = "md",
}: {
  name: string;
  size?: "sm" | "md" | "lg";
}) {
  const clean = (name || "U").trim();
  const parts = clean.split(/\s+/);
  const initials =
    parts.length >= 2
      ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
      : clean.slice(0, 2).toUpperCase();

  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = clean.charCodeAt(i) + ((hash << 5) - hash);
  }
  const palette = AVATAR_PALETTES[Math.abs(hash) % AVATAR_PALETTES.length];
  const dims =
    size === "sm"
      ? "w-8 h-8 text-[11px]"
      : size === "lg"
        ? "w-12 h-12 text-sm"
        : "w-10 h-10 text-xs";

  return (
    <div
      className={`${dims} ${palette} rounded-full font-bold flex items-center justify-center shrink-0`}
    >
      {initials}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-14 px-6">
      <div className="w-14 h-14 rounded-full bg-[#EEF2FF] flex items-center justify-center text-[#4C5CE5] mb-4">
        <Icon className="w-6 h-6" />
      </div>
      <h3 className="text-sm font-semibold text-[#141b2d]">{title}</h3>
      <p className="text-xs text-slate-500 mt-1 max-w-sm">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function SurfaceCard({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`bg-white rounded-[24px] shadow-[0_2px_18px_rgba(20,27,45,0.035)] border border-white/80 ${className}`}
    >
      {children}
    </div>
  );
}
