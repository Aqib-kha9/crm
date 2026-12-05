import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { EmployeeSession } from "@/models/EmployeeSession";
import {
  AUTH_COOKIE_NAME,
  extractTokenFromRequest,
  verifyAuthToken,
} from "@/lib/auth";

export async function POST(req: NextRequest) {
  try {
    const token = extractTokenFromRequest(req);
    if (token) {
      const payload = await verifyAuthToken(token);
      if (payload?.sid) {
        await connectDB();
        const session = await EmployeeSession.findById(payload.sid);
        if (session && session.status === "active") {
          const now = new Date();
          const start = session.approvedAt || session.requestedAt || now;
          session.status = "logged_out";
          session.loggedOutAt = now;
          session.logoutReason = "Signed out by employee";
          session.durationSeconds = Math.max(
            0,
            Math.round((now.getTime() - start.getTime()) / 1000)
          );
          await session.save();
        }
      }
    }
  } catch {
    // Always complete logout cookie cleanup cleanly
  }

  const res = NextResponse.json({
    success: true,
    data: { loggedOut: true },
  });
  res.cookies.set(AUTH_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return res;
}
