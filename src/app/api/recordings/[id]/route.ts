import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { CallRecording } from "@/models/CallRecording";
import { CallLog } from "@/models/CallLog";
import { deleteCloudinaryRecording } from "@/lib/cloudinary";
import { ok, fail, handleApiError } from "@/lib/api-response";

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireAuth(req);
    const { id } = await context.params;
    const recording = await CallRecording.findById(id);
    if (!recording) return fail("Recording not found", 404);

    if (
      user.role !== "admin" &&
      String(recording.employeeId) !== String(user._id)
    ) {
      return fail("Not authorized to delete this recording", 403);
    }

    if (recording.cloudinaryPublicId) {
      await deleteCloudinaryRecording(recording.cloudinaryPublicId);
    }

    await CallLog.updateMany(
      { recordingId: recording._id },
      { $set: { recordingId: null } }
    );
    await CallRecording.findByIdAndDelete(id);

    return ok({ deleted: true, id });
  } catch (err) {
    return handleApiError(err);
  }
}
