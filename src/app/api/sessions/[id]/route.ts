import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { EmployeeSession } from "@/models/EmployeeSession";
import { ok, fail, handleApiError } from "@/lib/api-response";

const actionSchema = z.object({
  action: z.enum(["approve", "reject", "force_logout"]),
  reason: z.string().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user: admin } = await requireAdmin(req);
    const { id } = await context.params;
    const body = actionSchema.parse(await req.json());

    const session = await EmployeeSession.findById(id);
    if (!session) {
      return fail("Session record not found", 404);
    }

    const now = new Date();

    if (body.action === "approve") {
      if (session.status !== "pending") {
        return fail(`Cannot approve session in '${session.status}' state`, 400);
      }
      session.status = "active";
      session.approvedAt = now;
      session.approvedBy = admin._id;
      session.lastActiveAt = now;
      await session.save();
    } else if (body.action === "reject") {
      if (session.status !== "pending") {
        return fail(`Cannot reject session in '${session.status}' state`, 400);
      }
      session.status = "rejected";
      session.rejectedAt = now;
      session.rejectedBy = admin._id;
      session.rejectionReason =
        body.reason?.trim() || "Login request declined by administrator";
      await session.save();
    } else if (body.action === "force_logout") {
      if (session.status !== "active") {
        return fail("Only active sessions can be forcefully logged out", 400);
      }
      const start = session.approvedAt || session.requestedAt || now;
      session.status = "force_logged_out";
      session.loggedOutAt = now;
      session.loggedOutBy = admin._id;
      session.logoutReason =
        body.reason?.trim() || "Logged out remotely by administrator";
      session.durationSeconds = Math.max(
        0,
        Math.round((now.getTime() - start.getTime()) / 1000)
      );
      await session.save();
    }

    const updated = await EmployeeSession.findById(id)
      .select("-secretCode")
      .populate("employeeId", "name employeeCode email phone department designation")
      .populate("approvedBy", "name employeeCode")
      .populate("rejectedBy", "name employeeCode")
      .populate("loggedOutBy", "name employeeCode")
      .lean();

    return ok(updated);
  } catch (err) {
    return handleApiError(err);
  }
}
