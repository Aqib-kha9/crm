import { NextRequest } from "next/server";
import mongoose from "mongoose";
import { requireAdmin } from "@/lib/auth";
import { UploadBatch } from "@/models/UploadBatch";
import { Candidate } from "@/models/Candidate";
import { cascadeDeleteCandidatesByIds } from "@/lib/candidate-query";
import { ok, fail, handleApiError } from "@/lib/api-response";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdmin(req);
    const { id } = await context.params;
    const batch = await UploadBatch.findById(id)
      .populate("uploadedBy", "name employeeCode")
      .lean();
    if (!batch) return fail("Batch not found", 404);
    return ok(batch);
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
    const batch = await UploadBatch.findById(id);
    if (!batch) return fail("Batch not found", 404);

    const candidateDocs = await Candidate.find({ uploadBatchId: id })
      .select("_id")
      .lean();
    const candidateIds = candidateDocs.map(
      (d) => d._id as mongoose.Types.ObjectId
    );
    const deletedCandidatesCount =
      await cascadeDeleteCandidatesByIds(candidateIds);

    await UploadBatch.findByIdAndDelete(id);

    return ok({
      deletedBatch: true,
      deletedCandidatesCount,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
