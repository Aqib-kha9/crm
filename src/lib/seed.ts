import { connectDB } from "@/lib/mongodb";
import { User } from "@/models/User";
import { SystemSettings } from "@/models/SystemSettings";
import { hashPassword } from "@/lib/auth";

let seedPromise: Promise<void> | null = null;

/**
 * Ensures initial SystemSettings and default Admin account exist in MongoDB
 * on first startup without requiring any separate CLI script.
 */
export async function ensureSeeded(): Promise<void> {
  if (seedPromise) return seedPromise;

  seedPromise = (async () => {
    await connectDB();

    await SystemSettings.findOneAndUpdate(
      { key: "default" },
      { $setOnInsert: { key: "default" } },
      { upsert: true, new: true }
    );

    const adminCount = await User.countDocuments({ role: "admin" });
    if (adminCount === 0) {
      const adminEmail =
        process.env.SEED_ADMIN_EMAIL || "admin@crm.local";
      const adminPassword =
        process.env.SEED_ADMIN_PASSWORD || "Admin@123";
      const passwordHash = await hashPassword(adminPassword);

      await User.create({
        name: "System Administrator",
        email: adminEmail.toLowerCase(),
        phone: "9999999999",
        passwordHash,
        role: "admin",
        employeeCode: "ADM-001",
        department: "Management",
        designation: "CRM Admin",
        isActive: true,
        shiftStart: "09:30",
        shiftEnd: "18:30",
      });
    }
  })().catch((err) => {
    seedPromise = null;
    throw err;
  });

  return seedPromise;
}
