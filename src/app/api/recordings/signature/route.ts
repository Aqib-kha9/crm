import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import {
  createRecordingUploadSignature,
  isCloudinaryConfigured,
} from "@/lib/cloudinary";
import { ok, fail, handleApiError } from "@/lib/api-response";

export async function POST(req: NextRequest) {
  try {
    await requireAuth(req);
    if (!isCloudinaryConfigured()) {
      return fail(
        "Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.",
        503
      );
    }
    const signatureData = createRecordingUploadSignature("crm-call-recordings");
    return ok(signatureData);
  } catch (err) {
    return handleApiError(err);
  }
}
