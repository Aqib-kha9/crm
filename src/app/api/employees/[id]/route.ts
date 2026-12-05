import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin, hashPassword } from "@/lib/auth";
import { User } from "@/models/User";
import { SystemSettings } from "@/models/SystemSettings";
import { Candidate } from "@/models/Candidate";
import { EmployeeSession } from "@/models/EmployeeSession";
import { ok, fail, handleApiError, normalizePhone } from "@/lib/api-response";

const updateSchema = z.object({
  name: z.string().min(2).optional(),
  phone: z.string().min(10).optional(),
  password: z.string().min(6).optional(),
  role: z.enum(["admin", "employee"]).optional(),
  department: z.string().optional(),
  designation: z.string().optional(),
  shiftStart: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  shiftEnd: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  isActive: z.boolean().optional(),
});

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdmin(req);
    const { id } = await context.params;
    const user = await User.findById(id).select("-passwordHash").lean();
    if (!user) return fail("Employee not found", 404);
    return ok(user);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user: currentAdmin } = await requireAdmin(req);
    const { id } = await context.params;
    const body = updateSchema.parse(await req.json());

    const existingTarget = await User.findById(id);
    if (!existingTarget) return fail("Employee not found", 404);

    const isSelf = String(currentAdmin._id) === id;

    // Protect all admin accounts from accidental deactivation or role demotion
    if (existingTarget.role === "admin") {
      if (body.isActive === false) {
        return fail(
          "Protected admin accounts cannot be deactivated to prevent losing system access.",
          403
        );
      }
      if (body.role === "employee") {
        return fail(
          "Admin role cannot be downgraded here to prevent losing system access.",
          403
        );
      }
      if (!isSelf && existingTarget.employeeCode === "ADM-001" && body.password) {
        return fail(
          "Only the primary system administrator can change their own password.",
          403
        );
      }
    }

    if (existingTarget.role !== "employee" && body.role === "employee") {
      const settings = await SystemSettings.findOne({ key: "default" }).lean();
      const maxEmp = settings?.maxEmployeeAccounts ?? 15;
      const count = await User.countDocuments({ role: "employee" });
      if (count >= maxEmp) {
        return fail(
          `Employee limit reached (${maxEmp} employee accounts allowed in Settings).`,
          400
        );
      }
    }

    const updates: Record<string, unknown> = {};
    if (body.name !== undefined) updates.name = body.name.trim();
    if (body.phone !== undefined) updates.phone = normalizePhone(body.phone);
    if (body.role !== undefined && existingTarget.role !== "admin") {
      updates.role = body.role;
    }
    if (body.department !== undefined) updates.department = body.department.trim();
    if (body.designation !== undefined) updates.designation = body.designation.trim();
    if (body.shiftStart !== undefined) updates.shiftStart = body.shiftStart;
    if (body.shiftEnd !== undefined) updates.shiftEnd = body.shiftEnd;
    if (body.isActive !== undefined && existingTarget.role !== "admin") {
      updates.isActive = body.isActive;
    }
    if (body.password) {
      updates.passwordHash = await hashPassword(body.password);
    }

    const updated = await User.findByIdAndUpdate(
      id,
      { $set: updates },
      { new: true }
    ).select("-passwordHash");

    if (!updated) return fail("Employee not found", 404);

    // If employee is deactivated, immediately terminate active & pending mobile sessions
    if (body.isActive === false && existingTarget.role !== "admin") {
      const now = new Date();
      const activeSessions = await EmployeeSession.find({
        employeeId: updated._id,
        status: "active",
      });
      for (const s of activeSessions) {
        const start = s.approvedAt || s.requestedAt || now;
        s.status = "force_logged_out";
        s.loggedOutAt = now;
        s.loggedOutBy = currentAdmin._id;
        s.logoutReason = "Account deactivated by administrator";
        s.durationSeconds = Math.max(
          0,
          Math.round((now.getTime() - start.getTime()) / 1000)
        );
        await s.save();
      }
      await EmployeeSession.updateMany(
        { employeeId: updated._id, status: "pending" },
        {
          $set: {
            status: "rejected",
            rejectedAt: now,
            rejectedBy: currentAdmin._id,
            rejectionReason: "Account deactivated by administrator",
          },
        }
      );
    }

    return ok(updated);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user: currentAdmin } = await requireAdmin(req);
    const { id } = await context.params;

    if (String(currentAdmin._id) === id) {
      return fail("You cannot delete your own active admin account", 403);
    }

    const target = await User.findById(id);
    if (!target) return fail("Employee not found", 404);

    if (target.role === "admin") {
      return fail(
        "Admin accounts are protected and cannot be deleted from Team Management.",
        403
      );
    }

    const unassignRes = await Candidate.updateMany(
      { assignedTo: target._id },
      { $set: { assignedTo: null } }
    );
    await EmployeeSession.deleteMany({ employeeId: target._id });
    await User.findByIdAndDelete(id);

    return ok({
      deleted: true,
      id,
      unassignedLeadsCount: unassignRes.modifiedCount || 0,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
