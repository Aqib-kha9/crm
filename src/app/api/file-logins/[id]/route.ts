import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import {
  FileLogin,
  FILE_LOGIN_STATUSES,
  DISBURSEMENT_STATUSES,
} from "@/models/FileLogin";
import { Candidate } from "@/models/Candidate";
import { ok, fail, handleApiError } from "@/lib/api-response";

const patchSchema = z.object({
  bankOrNbfcName: z.string().min(1).optional(),
  fileNumber: z.string().min(1).optional(),
  productType: z.string().optional(),
  loginAmount: z.number().min(0).optional(),
  loginStatus: z.enum(FILE_LOGIN_STATUSES).optional(),
  disbursementStatus: z.enum(DISBURSEMENT_STATUSES).optional(),
  disbursedAmount: z.number().min(0).optional(),
  disbursedDate: z.string().nullable().optional(),
  remarks: z.string().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireAuth(req);
    const { id } = await context.params;
    const file = await FileLogin.findById(id);
    if (!file) return fail("File login record not found", 404);

    if (user.role !== "admin" && String(file.employeeId) !== String(user._id)) {
      return fail("Not authorized to update this file", 403);
    }

    const body = patchSchema.parse(await req.json());
    if (body.bankOrNbfcName !== undefined)
      file.bankOrNbfcName = body.bankOrNbfcName.trim();
    if (body.fileNumber !== undefined) file.fileNumber = body.fileNumber.trim();
    if (body.productType !== undefined)
      file.productType = body.productType.trim();
    if (body.loginAmount !== undefined) file.loginAmount = body.loginAmount;
    if (body.loginStatus !== undefined) file.loginStatus = body.loginStatus;
    if (body.disbursementStatus !== undefined) {
      file.disbursementStatus = body.disbursementStatus;
      if (body.disbursementStatus === "Disbursed" && !file.disbursedDate) {
        file.disbursedDate = new Date();
      }
    }
    if (body.disbursedAmount !== undefined)
      file.disbursedAmount = body.disbursedAmount;
    if (body.disbursedDate !== undefined) {
      file.disbursedDate = body.disbursedDate
        ? new Date(body.disbursedDate)
        : null;
    }
    if (body.remarks !== undefined) file.remarks = body.remarks.trim();

    await file.save();

    if (file.disbursementStatus === "Disbursed") {
      await Candidate.findByIdAndUpdate(file.candidateId, {
        $set: { status: "Disbursed" },
      });
    }

    const populated = await FileLogin.findById(file._id)
      .populate("candidateId", "name phone")
      .populate("employeeId", "name employeeCode")
      .lean();

    return ok(populated);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireAuth(req);
    const { id } = await context.params;
    const file = await FileLogin.findById(id);
    if (!file) return fail("File login record not found", 404);

    if (user.role !== "admin" && String(file.employeeId) !== String(user._id)) {
      return fail("Not authorized to delete this file", 403);
    }

    await FileLogin.findByIdAndDelete(id);
    return ok({ deleted: true, id });
  } catch (err) {
    return handleApiError(err);
  }
}
