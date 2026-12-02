import { connectDB } from "@/lib/mongodb";
import { isCloudinaryConfigured } from "@/lib/cloudinary";
import { ensureSeeded } from "@/lib/seed";
import { ok, handleApiError } from "@/lib/api-response";

export async function GET() {
  try {
    await connectDB();
    await ensureSeeded();
    return ok({
      status: "ok",
      database: "connected",
      cloudinaryConfigured: isCloudinaryConfigured(),
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
