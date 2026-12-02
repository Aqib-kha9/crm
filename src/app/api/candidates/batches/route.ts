import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { UploadBatch } from "@/models/UploadBatch";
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
