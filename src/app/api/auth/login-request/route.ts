import { NextRequest } from "next/server";
import { z } from "zod";
import { connectDB } from "@/lib/mongodb";
import { EmployeeSession } from "@/models/EmployeeSession";
import { User } from "@/models/User";
import { signAuthToken } from "@/lib/auth";
import { ok, fail, handleApiError } from "@/lib/api-response";

const cancelSchema = z.object({
  sessionId: z.string().min(1),
  secretCode: z.string().min(1),
  action: z.literal("cancel"),
});

export async function GET(req: NextRequest) {
  try {
    await connectDB();
    const { searchParams } = new URL(req.url);
    const sessionId = (searchParams.get("sessionId") || "").trim();
    const secretCode = (searchParams.get("secretCode") || "").trim();

    if (!sessionId || !secretCode) {
      return fail("sessionId and secretCode are required", 400);
    }

    const session = await EmployeeSession.findById(sessionId);
    if (!session || session.secretCode !== secretCode) {
      return fail("Login request not found or invalid", 404);
    }

    if (session.status === "pending") {
      return ok({
        status: "pending",
        requestedAt: session.requestedAt,
      });
    }

    if (session.status === "rejected") {
      return ok({
        status: "rejected",
        rejectionReason:
          session.rejectionReason ||
          "Your login request was rejected by the administrator.",
      });
    }

    if (session.status !== "active") {
      return ok({
        status: session.status,
        message: session.logoutReason || "Login request is no longer active.",
      });
    }

    const user = await User.findById(session.employeeId).select("-passwordHash");
    if (!user || !user.isActive) {
      return ok({
        status: "rejected",
        rejectionReason: "Employee account is deactivated or not found.",
      });
    }

    const now = new Date();
    user.lastLoginAt = now;
    session.lastActiveAt = now;
    await Promise.all([user.save(), session.save()]);

    const token = await signAuthToken(
      {
        sub: String(user._id),
        email: user.email,
        role: user.role,
        name: user.name,
        sid: String(session._id),
      },
      "365d"
    );

    return ok({
      status: "active",
      sessionId: String(session._id),
      approvedAt: session.approvedAt,
      token,
      user: {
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
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    await connectDB();
    const body = cancelSchema.parse(await req.json());
    const session = await EmployeeSession.findById(body.sessionId);
    if (!session || session.secretCode !== body.secretCode) {
      return fail("Login request not found", 404);
    }

    if (session.status === "pending") {
      session.status = "expired";
      session.loggedOutAt = new Date();
      session.logoutReason = "Cancelled by employee before approval";
      await session.save();
    }

    return ok({ cancelled: true });
  } catch (err) {
    return handleApiError(err);
  }
}
