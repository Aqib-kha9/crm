import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { CallLog, CALL_STATUSES } from "@/models/CallLog";
import { Candidate } from "@/models/Candidate";
import { ok, fail, handleApiError } from "@/lib/api-response";

const patchSchema = z.object({
  callStatus: z.enum(CALL_STATUSES).optional(),
  productType: z.string().optional(),
  requestedAmount: z.number().min(0).optional(),
  remarks: z.string().optional(),
  durationSeconds: z.number().min(0).optional(),
  followUpDate: z.string().nullable().optional(),
  followUpNotes: z.string().optional(),
  followUpCompleted: z.boolean().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireAuth(req);
    const { id } = await context.params;
    const callLog = await CallLog.findById(id);
    if (!callLog) return fail("Call log not found", 404);

    if (
      user.role !== "admin" &&
      String(callLog.employeeId) !== String(user._id)
    ) {
      return fail("Not authorized to edit this call log", 403);
    }

    const body = patchSchema.parse(await req.json());
    if (body.callStatus !== undefined) {
      callLog.callStatus = body.callStatus;
      await Candidate.findByIdAndUpdate(callLog.candidateId, {
        $set: { lastCallStatus: body.callStatus },
      });
    }
    if (body.productType !== undefined && body.productType.trim() !== "") {
      callLog.productType = body.productType.trim();
      await Candidate.findByIdAndUpdate(callLog.candidateId, {
        $set: { productType: body.productType.trim() },
      });
    }
    if (body.requestedAmount !== undefined && body.requestedAmount > 0) {
      callLog.requestedAmount = body.requestedAmount;
      await Candidate.findByIdAndUpdate(callLog.candidateId, {
        $set: { requestedAmount: body.requestedAmount },
      });
    }
    if (body.remarks !== undefined) callLog.remarks = body.remarks.trim();
    if (body.durationSeconds !== undefined)
      callLog.durationSeconds = body.durationSeconds;
    if (body.followUpNotes !== undefined)
      callLog.followUpNotes = body.followUpNotes.trim();
    if (body.followUpCompleted !== undefined) {
      callLog.followUpCompleted = body.followUpCompleted;
      await callLog.save();
      if (body.followUpCompleted) {
        const nextPending = await CallLog.findOne({
          candidateId: callLog.candidateId,
          followUpDate: { $ne: null },
          followUpCompleted: false,
        })
          .sort({ followUpDate: 1 })
          .lean();
        await Candidate.findByIdAndUpdate(callLog.candidateId, {
          $set: { nextFollowUpAt: nextPending?.followUpDate ?? null },
        });
      }
    }
    if (body.followUpDate !== undefined) {
      callLog.followUpDate = body.followUpDate
        ? new Date(body.followUpDate)
        : null;
      await Candidate.findByIdAndUpdate(callLog.candidateId, {
        $set: { nextFollowUpAt: callLog.followUpDate },
      });
    }

    await callLog.save();
    return ok(callLog);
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
    const callLog = await CallLog.findById(id);
    if (!callLog) return fail("Call log not found", 404);

    if (
      user.role !== "admin" &&
      String(callLog.employeeId) !== String(user._id)
    ) {
      return fail("Not authorized to delete this call log", 403);
    }

    await CallLog.findByIdAndDelete(id);
    const remainingCalls = await CallLog.countDocuments({
      candidateId: callLog.candidateId,
    });
    const candUpdate: Record<string, unknown> = { totalCalls: remainingCalls };
    if (callLog.followUpDate) {
      candUpdate.nextFollowUpAt = null;
    }
    await Candidate.findByIdAndUpdate(callLog.candidateId, {
      $set: candUpdate,
    });
    return ok({ deleted: true, id });
  } catch (err) {
    return handleApiError(err);
  }
}
