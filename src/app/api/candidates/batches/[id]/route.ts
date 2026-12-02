import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { UploadBatch } from "@/models/UploadBatch";
import { Candidate } from "@/models/Candidate";
import { CallLog } from "@/models/CallLog";
import { CallRecording } from "@/models/CallRecording";
import { LeadTransfer } from "@/models/LeadTransfer";
import { FileLogin } from "@/models/FileLogin";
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

    const candidateIds = await Candidate.find({ uploadBatchId: id }).distinct(
      "_id"
    );
    const [deletedCandidates] = await Promise.all([
      Candidate.deleteMany({ uploadBatchId: id }),
      candidateIds.length > 0
        ? CallLog.deleteMany({ candidateId: { $in: candidateIds } })
        : Promise.resolve(),
      candidateIds.length > 0
        ? CallRecording.deleteMany({ candidateId: { $in: candidateIds } })
        : Promise.resolve(),
      candidateIds.length > 0
        ? LeadTransfer.deleteMany({ candidateId: { $in: candidateIds } })
        : Promise.resolve(),
      candidateIds.length > 0
        ? FileLogin.deleteMany({ candidateId: { $in: candidateIds } })
        : Promise.resolve(),
    ]);

    await UploadBatch.findByIdAndDelete(id);

    return ok({
      deletedBatch: true,
      deletedCandidatesCount: deletedCandidates.deletedCount,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
