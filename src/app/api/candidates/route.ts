import { NextRequest } from "next/server";
import { z } from "zod";
import mongoose from "mongoose";
import { requireAuth, requireAdmin } from "@/lib/auth";
import { Candidate, CANDIDATE_STATUSES } from "@/models/Candidate";
import { CallLog } from "@/models/CallLog";
import { CallRecording } from "@/models/CallRecording";
import { FileLogin } from "@/models/FileLogin";
import { LeadTransfer } from "@/models/LeadTransfer";
import { User } from "@/models/User";
import { getLocalDateKey } from "@/lib/geo";
import { ok, created, fail, handleApiError, normalizePhone } from "@/lib/api-response";

const createCandidateSchema = z.object({
  name: z.string().min(2, "Candidate name is required"),
  phone: z.string().min(10, "Valid phone number is required"),
  alternatePhone: z.string().optional(),
  email: z.string().email().optional().or(z.literal("")),
  city: z.string().optional(),
  state: z.string().optional(),
  source: z.string().optional(),
  productType: z.string().optional(),
  requestedAmount: z.number().min(0).optional(),
  status: z.enum(CANDIDATE_STATUSES).optional(),
  assignedTo: z.string().nullable().optional(),
  notes: z.string().optional(),
  monthKey: z.string().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const { searchParams } = new URL(req.url);

    const page = Math.max(1, Number(searchParams.get("page") || 1));
    const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit") || 25)));
    const search = (searchParams.get("search") || "").trim();
    const status = searchParams.get("status") || "";
    const assignedTo = searchParams.get("assignedTo") || "";
    const monthKey = searchParams.get("monthKey") || "";
    const dateKey = searchParams.get("dateKey") || "";
    const followUpOnly = searchParams.get("followUpOnly") === "true";

    const filter: Record<string, unknown> = {};

    // Employees can only view their own assigned candidates
    if (user.role !== "admin") {
      filter.assignedTo = user._id;
    } else if (assignedTo === "unassigned") {
      filter.assignedTo = null;
    } else if (assignedTo && mongoose.Types.ObjectId.isValid(assignedTo)) {
      filter.assignedTo = new mongoose.Types.ObjectId(assignedTo);
    }

    if (status && CANDIDATE_STATUSES.includes(status as (typeof CANDIDATE_STATUSES)[number])) {
      filter.status = status;
    }
    if (monthKey) {
      filter.monthKey = monthKey;
    }
    if (dateKey && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      const tzOffsetMs = 330 * 60 * 1000;
      const start = new Date(
        new Date(`${dateKey}T00:00:00.000Z`).getTime() - tzOffsetMs
      );
      const end = new Date(
        new Date(`${dateKey}T23:59:59.999Z`).getTime() - tzOffsetMs
      );
      filter.createdAt = { $gte: start, $lte: end };
    }
    if (followUpOnly) {
      filter.nextFollowUpAt = { $ne: null };
    }
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escaped, "i");
      filter.$or = [
        { name: regex },
        { phone: regex },
        { alternatePhone: regex },
        { email: regex },
        { city: regex },
      ];
    }

    const skip = (page - 1) * limit;

    const [items, total, employees] = await Promise.all([
      Candidate.find(filter)
        .populate("assignedTo", "name employeeCode email phone")
        .sort({ updatedAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Candidate.countDocuments(filter),
      user.role === "admin"
        ? User.find({ role: "employee" })
            .select("name employeeCode isActive")
            .sort({ name: 1 })
            .lean()
        : Promise.resolve([]),
    ]);

    return ok({
      candidates: items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      employees,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const body = createCandidateSchema.parse(await req.json());

    const phone = normalizePhone(body.phone);
    if (phone.length < 10) {
      return fail("Phone number must contain at least 10 digits", 400);
    }

    const duplicate = await Candidate.findOne({ phone });
    if (duplicate) {
      return fail(`Duplicate phone number: candidate "${duplicate.name}" already exists`, 409);
    }

    const monthKey = body.monthKey || getLocalDateKey().slice(0, 7);
    let assignedId: mongoose.Types.ObjectId | null = null;
    if (user.role === "admin") {
      if (body.assignedTo && mongoose.Types.ObjectId.isValid(body.assignedTo)) {
        assignedId = new mongoose.Types.ObjectId(body.assignedTo);
      }
    } else {
      assignedId = user._id as mongoose.Types.ObjectId;
    }

    const candidate = await Candidate.create({
      name: body.name.trim(),
      phone,
      alternatePhone: body.alternatePhone ? normalizePhone(body.alternatePhone) : "",
      email: body.email?.trim() || "",
      city: body.city?.trim() || "",
      state: body.state?.trim() || "",
      source: body.source?.trim() || "Manual Entry",
      productType: body.productType?.trim() || "Personal Loan",
      requestedAmount: body.requestedAmount ?? 0,
      status: body.status || "New",
      assignedTo: assignedId,
      monthKey,
      notes: body.notes?.trim() || "",
      createdBy: user._id,
    });

    if (assignedId) {
      await LeadTransfer.create({
        candidateId: candidate._id,
        fromEmployeeId: null,
        toEmployeeId: assignedId,
        transferredBy: user._id,
        reason: "Initial candidate assignment",
        transferType: "initial_allocation",
        previousStatus: candidate.status,
      });
    }

    const populated = await Candidate.findById(candidate._id)
      .populate("assignedTo", "name employeeCode")
      .lean();

    return created(populated);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    await requireAdmin(req);
    const { ids } = z
      .object({ ids: z.array(z.string()).min(1) })
      .parse(await req.json());
    const validIds = ids.filter((id) => mongoose.Types.ObjectId.isValid(id));
    if (validIds.length === 0) {
      return fail("No valid candidate IDs provided", 400);
    }
    const [result] = await Promise.all([
      Candidate.deleteMany({ _id: { $in: validIds } }),
      CallLog.deleteMany({ candidateId: { $in: validIds } }),
      CallRecording.deleteMany({ candidateId: { $in: validIds } }),
      LeadTransfer.deleteMany({ candidateId: { $in: validIds } }),
      FileLogin.deleteMany({ candidateId: { $in: validIds } }),
    ]);
    return ok({ deletedCount: result.deletedCount });
  } catch (err) {
    return handleApiError(err);
  }
}
