import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth, verifyPassword, hashPassword } from "@/lib/auth";
import { User } from "@/models/User";
import { ok, fail, handleApiError } from "@/lib/api-response";

const schema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(6, "New password must be at least 6 characters"),
});

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const body = schema.parse(await req.json());

    const fullUser = await User.findById(user._id);
    if (!fullUser) return fail("User not found", 404);

    const match = await verifyPassword(
      body.currentPassword,
      fullUser.passwordHash
    );
    if (!match) return fail("Current password is incorrect", 400);

    fullUser.passwordHash = await hashPassword(body.newPassword);
    await fullUser.save();

    return ok({ message: "Password updated successfully" });
  } catch (err) {
    return handleApiError(err);
  }
}
