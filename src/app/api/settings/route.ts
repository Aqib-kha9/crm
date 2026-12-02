import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth, requireAdmin } from "@/lib/auth";
import { SystemSettings } from "@/models/SystemSettings";
import { ok, handleApiError } from "@/lib/api-response";

const updateSchema = z.object({
  companyName: z.string().min(1).optional(),
  officeLocation: z
    .object({
      name: z.string().min(1),
      address: z.string(),
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
    })
    .optional(),
  geofenceRadiusMeters: z.number().min(5).max(5000).optional(),
  strictGeofence: z.boolean().optional(),
  blockMockLocation: z.boolean().optional(),
  lateThresholdMinutes: z.number().min(1).max(180).optional(),
  defaultShiftStart: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  defaultShiftEnd: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  timezoneOffsetMinutes: z.number().optional(),
  maxEmployeeAccounts: z.number().min(1).max(500).optional(),
  allowEmployeeRecordingAccess: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  try {
    await requireAuth(req);
    const settings = await SystemSettings.findOneAndUpdate(
      { key: "default" },
      { $setOnInsert: { key: "default" } },
      { upsert: true, new: true }
    );
    return ok(settings);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    await requireAdmin(req);
    const body = updateSchema.parse(await req.json());
    const settings = await SystemSettings.findOneAndUpdate(
      { key: "default" },
      { $set: body },
      { upsert: true, new: true }
    );
    return ok(settings);
  } catch (err) {
    return handleApiError(err);
  }
}
