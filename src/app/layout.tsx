import type { Metadata } from "next";
import "./globals.css";
import { AuthProvider } from "@/components/AuthProvider";

export const metadata: Metadata = {
  title: "Fycle Groww Pvt Ltd — CRM & Calling Management System",
  description:
    "Fycle Groww Pvt Ltd Enterprise CRM for Candidate Calling, Lead Allocation, Swap Shift, Geofenced Attendance, File Login & Disbursements",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full bg-slate-50 text-slate-900 font-sans">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
