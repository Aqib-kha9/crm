import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { z } from "zod";
import { connectDB } from "@/lib/mongodb";
import { ensureSeeded } from "@/lib/seed";
import { User } from "@/models/User";
import { EmployeeSession } from "@/models/EmployeeSession";
import {
  AUTH_COOKIE_NAME,
  signAuthToken,
  verifyPassword,
} from "@/lib/auth";
import { fail, handleApiError } from "@/lib/api-response";

const loginSchema = z.object({
  email: z.string().email("Valid email is required"),
  password: z.string().min(1, "Password is required"),
  rememberMe: z.boolean().optional().default(true),
  clientType: z.enum(["web", "mobile"]).optional().default("web"),
  deviceInfo: z.string().optional(),
});

function getClientIp(req: NextRequest) {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "";
}

export async function POST(req: NextRequest) {
  try {
    await connectDB();
    await ensureSeeded();

    const body = await req.json();
    const parsed = loginSchema.parse(body);

    const user = await User.findOne({
      email: parsed.email.toLowerCase().trim(),
    });
    if (!user) {
      return fail("Invalid email or password", 401);
    }
    if (!user.isActive) {
      return fail(
        "Account is deactivated. Please contact your administrator.",
        403
      );
    }

    const valid = await verifyPassword(parsed.password, user.passwordHash);
    if (!valid) {
      return fail("Invalid email or password", 401);
    }

    const userSafe = {
      _id: String(user._id),
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
      employeeCode: user.employeeCode,
      department: user.department,
      designation: user.designation,
      isActive: user.isActive,
      shiftStart: user.shiftStart,
      shiftEnd: user.shiftEnd,
      lastLoginAt: user.lastLoginAt,
    };

    const ipAddress = getClientIp(req);
    const deviceInfo =
      parsed.deviceInfo?.trim() ||
      (parsed.clientType === "mobile"
        ? "Android Mobile App"
        : "Web Browser");

    // Every employee login from Mobile App requires Admin approval first
    if (parsed.clientType === "mobile" && user.role === "employee") {
      await EmployeeSession.updateMany(
        { employeeId: user._id, status: "pending" },
        {
          $set: {
            status: "expired",
            loggedOutAt: new Date(),
            logoutReason: "Superseded by a newer login request",
          },
        }
      );

      const session = await EmployeeSession.create({
        employeeId: user._id,
        platform: "mobile",
        deviceInfo,
        ipAddress,
        status: "pending",
        secretCode: randomUUID(),
        requestedAt: new Date(),
      });

      return NextResponse.json({
        success: true,
        data: {
          requiresApproval: true,
          sessionId: String(session._id),
          secretCode: session.secretCode,
          status: "pending",
          requestedAt: session.requestedAt,
          user: userSafe,
        },
      });
    }

    // Admin (web or mobile) or Web login proceeds directly; track admin mobile session cleanly too
    let sid: string | undefined;
    if (parsed.clientType === "mobile") {
      const now = new Date();
      const session = await EmployeeSession.create({
        employeeId: user._id,
        platform: "mobile",
        deviceInfo,
        ipAddress,
        status: "active",
        secretCode: randomUUID(),
        requestedAt: now,
        approvedAt: now,
        approvedBy: user._id,
        lastActiveAt: now,
      });
      sid = String(session._id);
    }

    user.lastLoginAt = new Date();
    await user.save();

    const remember = parsed.rememberMe !== false;
    const token = await signAuthToken(
      {
        sub: String(user._id),
        email: user.email,
        role: user.role,
        name: user.name,
        sid,
      },
      remember ? "365d" : "30d"
    );

    const res = NextResponse.json({
      success: true,
      data: {
        requiresApproval: false,
        sessionId: sid,
        user: { ...userSafe, lastLoginAt: user.lastLoginAt },
        token,
      },
    });

    res.cookies.set(AUTH_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: remember ? 60 * 60 * 24 * 365 : 60 * 60 * 24 * 30,
    });

    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
