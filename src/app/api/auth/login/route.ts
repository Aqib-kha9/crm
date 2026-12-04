import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { connectDB } from "@/lib/mongodb";
import { ensureSeeded } from "@/lib/seed";
import { User } from "@/models/User";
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
});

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

    user.lastLoginAt = new Date();
    await user.save();

    const remember = parsed.rememberMe !== false;
    const token = await signAuthToken(
      {
        sub: String(user._id),
        email: user.email,
        role: user.role,
        name: user.name,
      },
      remember ? "365d" : "30d"
    );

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

    const res = NextResponse.json({
      success: true,
      data: { user: userSafe, token },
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
