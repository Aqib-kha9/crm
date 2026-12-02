import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { SystemSettings } from "@/models/SystemSettings";
import { ok, handleApiError } from "@/lib/api-response";

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const settings = await SystemSettings.findOne({ key: "default" }).lean();
    return ok({ user, settings });
  } catch (err) {
    return handleApiError(err);
  }
}
