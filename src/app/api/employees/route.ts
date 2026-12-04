import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin, hashPassword } from "@/lib/auth";
import { User } from "@/models/User";
import { SystemSettings } from "@/models/SystemSettings";
import { Candidate } from "@/models/Candidate";
import { CallLog } from "@/models/CallLog";
import { FileLogin } from "@/models/FileLogin";
import { ok, created, fail, handleApiError, normalizePhone } from "@/lib/api-response";

const createEmployeeSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters"),
  email: z.string().email("Valid email is required"),
  phone: z.string().min(10, "Valid phone number is required"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  role: z.enum(["admin", "employee"]).default("employee"),
  employeeCode: z.string().min(2).optional(),
  department: z.string().optional(),
  designation: z.string().optional(),
  shiftStart: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  shiftEnd: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  isActive: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req);
    const { searchParams } = new URL(req.url);
    const role = searchParams.get("role");
    const activeOnly = searchParams.get("activeOnly");

    const filter: Record<string, unknown> = {};
    if (role === "admin" || role === "employee") filter.role = role;
    if (activeOnly === "true") filter.isActive = true;

    const users = await User.find(filter)
      .select("-passwordHash")
      .sort({ createdAt: -1 })
      .lean();

    // Aggregate per-employee performance metrics
    const [leadCounts, callStats, fileStats] = await Promise.all([
      Candidate.aggregate([
        { $match: { assignedTo: { $ne: null } } },
        { $group: { _id: "$assignedTo", count: { $sum: 1 } } },
      ]),
      CallLog.aggregate([
        {
          $group: {
            _id: "$employeeId",
            totalCalls: { $sum: 1 },
            receivedCalls: {
              $sum: { $cond: [{ $eq: ["$callStatus", "Received"] }, 1, 0] },
            },
            interestedCalls: {
              $sum: { $cond: [{ $eq: ["$callStatus", "Interested"] }, 1, 0] },
            },
          },
        },
      ]),
      FileLogin.aggregate([
        {
          $group: {
            _id: "$employeeId",
            filesLoggedIn: { $sum: 1 },
            disbursedCount: {
              $sum: {
                $cond: [{ $eq: ["$disbursementStatus", "Disbursed"] }, 1, 0],
              },
            },
            disbursedAmount: { $sum: "$disbursedAmount" },
          },
        },
      ]),
    ]);

    const leadMap = new Map(leadCounts.map((x) => [String(x._id), x.count]));
    const callMap = new Map(callStats.map((x) => [String(x._id), x]));
    const fileMap = new Map(fileStats.map((x) => [String(x._id), x]));

    const enriched = users.map((u) => {
      const id = String(u._id);
      const c = callMap.get(id);
      const f = fileMap.get(id);
      return {
        ...u,
        _id: id,
        metrics: {
          assignedCandidates: leadMap.get(id) ?? 0,
          totalCalls: c?.totalCalls ?? 0,
          receivedCalls: c?.receivedCalls ?? 0,
          interestedCalls: c?.interestedCalls ?? 0,
          filesLoggedIn: f?.filesLoggedIn ?? 0,
          disbursedCount: f?.disbursedCount ?? 0,
          disbursedAmount: f?.disbursedAmount ?? 0,
        },
      };
    });

    return ok({ employees: enriched });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    await requireAdmin(req);
    const body = createEmployeeSchema.parse(await req.json());

    const settings = await SystemSettings.findOne({ key: "default" });
    const maxEmployees = settings?.maxEmployeeAccounts ?? 15;

    if (body.role === "employee") {
      const existingEmployees = await User.countDocuments({ role: "employee" });
      if (existingEmployees >= maxEmployees) {
        return fail(
          `Employee limit reached (${maxEmployees} employee accounts allowed in Settings).`,
          400
        );
      }
    }

    const emailLower = body.email.toLowerCase().trim();
    const existing = await User.findOne({ email: emailLower });
    if (existing) {
      return fail("An account with this email already exists", 409);
    }

    const prefix = body.role === "admin" ? "ADM" : "EMP";
    let employeeCode = body.employeeCode?.trim().toUpperCase();
    if (!employeeCode) {
      const samePrefix = await User.find({
        employeeCode: new RegExp(`^${prefix}-\\d+$`, "i"),
      })
        .select("employeeCode")
        .lean();
      let maxNum = 0;
      for (const u of samePrefix) {
        const n = Number(String(u.employeeCode).split("-")[1] || 0);
        if (Number.isFinite(n) && n > maxNum) maxNum = n;
      }
      employeeCode = `${prefix}-${String(maxNum + 1).padStart(3, "0")}`;
    }

    const codeExists = await User.findOne({ employeeCode });
    if (codeExists) {
      return fail("Employee code already exists", 409);
    }

    const passwordHash = await hashPassword(body.password);
    const user = await User.create({
      name: body.name.trim(),
      email: emailLower,
      phone: normalizePhone(body.phone),
      passwordHash,
      role: body.role,
      employeeCode,
      department: body.department?.trim() || "Sales & Calling",
      designation: body.designation?.trim() || (body.role === "admin" ? "CRM Admin" : "Telecaller"),
      shiftStart: body.shiftStart || settings?.defaultShiftStart || "09:30",
      shiftEnd: body.shiftEnd || settings?.defaultShiftEnd || "18:30",
      isActive: body.isActive ?? true,
    });

    const userObj = user.toObject();
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { passwordHash: _removed, ...safe } = userObj;
    return created(safe);
  } catch (err) {
    return handleApiError(err);
  }
}
