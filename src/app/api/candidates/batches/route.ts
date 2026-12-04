import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { UploadBatch } from "@/models/UploadBatch";
import { Candidate } from "@/models/Candidate";
import { ok, handleApiError } from "@/lib/api-response";

export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req);
    const batches = await UploadBatch.find()
      .populate("uploadedBy", "name employeeCode")
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    return ok({ batches });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * Deletes empty / failed batches that have 0 inserted candidates remaining in CRM.
 */
export async function DELETE(req: NextRequest) {
  try {
    await requireAdmin(req);
    const zeroBatches = await UploadBatch.find({
      $or: [{ insertedCount: 0 }, { status: "failed" }],
    })
      .select("_id")
      .lean();

    const deletableIds = [];
    for (const b of zeroBatches) {
      const count = await Candidate.countDocuments({ uploadBatchId: b._id });
      if (count === 0) {
        deletableIds.push(b._id);
      }
    }

    if (deletableIds.length === 0) {
      return ok({ deletedBatchesCount: 0 });
    }

    const res = await UploadBatch.deleteMany({ _id: { $in: deletableIds } });
    return ok({ deletedBatchesCount: res.deletedCount || 0 });
  } catch (err) {
    return handleApiError(err);
  }
}
