import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { Attendance } from "@/models/Attendance";
import { ok, fail, handleApiError } from "@/lib/api-response";

const patchSchema = z.object({
  status: z.enum(["Present", "Late", "Half Day", "Absent"]).optional(),
  isLate: z.boolean().optional(),
  lateByMinutes: z.number().min(0).optional(),
  workingMinutes: z.number().min(0).optional(),
  notes: z.string().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user: admin } = await requireAdmin(req);
    const { id } = await context.params;
    const body = patchSchema.parse(await req.json());

    const record = await Attendance.findByIdAndUpdate(
      id,
      { $set: { ...body, regularizedBy: admin._id } },
      { new: true }
    ).populate("employeeId", "name employeeCode");

    if (!record) return fail("Attendance record not found", 404);
    return ok(record);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdmin(req);
    const { id } = await context.params;
    const deleted = await Attendance.findByIdAndDelete(id);
    if (!deleted) return fail("Attendance record not found", 404);
    return ok({ deleted: true, id });
  } catch (err) {
    return handleApiError(err);
  }
}
