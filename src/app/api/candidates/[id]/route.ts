import { NextRequest } from "next/server";
import { z } from "zod";
import mongoose from "mongoose";
import { requireAuth, requireAdmin } from "@/lib/auth";
import { Candidate, CANDIDATE_STATUSES } from "@/models/Candidate";
import { CallLog } from "@/models/CallLog";
import { CallRecording } from "@/models/CallRecording";
import { LeadTransfer } from "@/models/LeadTransfer";
import { FileLogin } from "@/models/FileLogin";
import { SystemSettings } from "@/models/SystemSettings";
import { ok, fail, handleApiError, normalizePhone } from "@/lib/api-response";

const updateCandidateSchema = z.object({
  name: z.string().min(2).optional(),
  phone: z.string().min(10).optional(),
  alternatePhone: z.string().optional(),
  email: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  source: z.string().optional(),
  productType: z.string().optional(),
  requestedAmount: z.number().min(0).optional(),
  status: z.enum(CANDIDATE_STATUSES).optional(),
  assignedTo: z.string().nullable().optional(),
  nextFollowUpAt: z.string().nullable().optional(),
  notes: z.string().optional(),
  transferReason: z.string().optional(),
});

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireAuth(req);
    const { id } = await context.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return fail("Invalid candidate ID", 400);
    }

    const candidate = await Candidate.findById(id)
      .populate("assignedTo", "name employeeCode email phone")
      .lean();

    if (!candidate) return fail("Candidate not found", 404);

    if (
      user.role !== "admin" &&
      String(candidate.assignedTo?._id || candidate.assignedTo) !==
        String(user._id)
    ) {
      return fail("You are not authorized to view this candidate", 403);
    }

    const settings = await SystemSettings.findOne({ key: "default" }).lean();
    const canViewRecordings =
      user.role === "admin" ||
      settings?.allowEmployeeRecordingAccess !== false;

    const [callLogs, recordings, transfers, fileLogins] = await Promise.all([
      CallLog.find({ candidateId: id })
        .populate("employeeId", "name employeeCode")
        .populate("recordingId")
        .sort({ callStartedAt: -1 })
        .lean(),
      canViewRecordings
        ? CallRecording.find({ candidateId: id })
            .populate("employeeId", "name employeeCode")
            .sort({ recordedAt: -1 })
            .lean()
        : Promise.resolve([]),
      LeadTransfer.find({ candidateId: id })
        .populate("fromEmployeeId", "name employeeCode")
        .populate("toEmployeeId", "name employeeCode")
        .populate("transferredBy", "name employeeCode")
        .sort({ transferredAt: -1 })
        .lean(),
      FileLogin.find({ candidateId: id })
        .populate("employeeId", "name employeeCode")
        .sort({ loginDate: -1 })
        .lean(),
    ]);

    return ok({
      candidate,
      callLogs,
      recordings,
      transfers,
      fileLogins,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireAuth(req);
    const { id } = await context.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return fail("Invalid candidate ID", 400);
    }

    const candidate = await Candidate.findById(id);
    if (!candidate) return fail("Candidate not found", 404);

    if (
      user.role !== "admin" &&
      String(candidate.assignedTo) !== String(user._id)
    ) {
      return fail("You can only update candidates assigned to you", 403);
    }

    const body = updateCandidateSchema.parse(await req.json());

    if (body.phone !== undefined) {
      const normalized = normalizePhone(body.phone);
      const dup = await Candidate.findOne({
        phone: normalized,
        _id: { $ne: candidate._id },
      });
      if (dup) return fail("Another candidate already uses this phone number", 409);
      candidate.phone = normalized;
    }

    if (body.name !== undefined) candidate.name = body.name.trim();
    if (body.alternatePhone !== undefined)
      candidate.alternatePhone = normalizePhone(body.alternatePhone);
    if (body.email !== undefined) candidate.email = body.email.trim();
    if (body.city !== undefined) candidate.city = body.city.trim();
    if (body.state !== undefined) candidate.state = body.state.trim();
    if (body.source !== undefined) candidate.source = body.source.trim();
    if (body.productType !== undefined)
      candidate.productType = body.productType.trim();
    if (body.requestedAmount !== undefined)
      candidate.requestedAmount = body.requestedAmount;
    if (body.status !== undefined) candidate.status = body.status;
    if (body.notes !== undefined) candidate.notes = body.notes.trim();
    if (body.nextFollowUpAt !== undefined) {
      candidate.nextFollowUpAt = body.nextFollowUpAt
        ? new Date(body.nextFollowUpAt)
        : null;
    }

    // Only Admin can reassign directly from candidate edit
    if (user.role === "admin" && body.assignedTo !== undefined) {
      const prevAssigned = candidate.assignedTo
        ? String(candidate.assignedTo)
        : null;
      const nextAssigned = body.assignedTo || null;

      if (prevAssigned !== nextAssigned) {
        candidate.assignedTo = nextAssigned
          ? new mongoose.Types.ObjectId(nextAssigned)
          : null;
        if (nextAssigned) {
          await LeadTransfer.create({
            candidateId: candidate._id,
            fromEmployeeId: prevAssigned
              ? new mongoose.Types.ObjectId(prevAssigned)
              : null,
            toEmployeeId: new mongoose.Types.ObjectId(nextAssigned),
            transferredBy: user._id,
            reason: body.transferReason || "Updated via candidate profile",
            transferType: prevAssigned ? "individual" : "initial_allocation",
            previousStatus: candidate.status,
          });
        }
      }
    }

    await candidate.save();
    const updated = await Candidate.findById(candidate._id)
      .populate("assignedTo", "name employeeCode email phone")
      .lean();

    return ok(updated);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdmin(req);
    const { id } = await context.params;
    const deleted = await Candidate.findByIdAndDelete(id);
    if (!deleted) return fail("Candidate not found", 404);

    await Promise.all([
      CallLog.deleteMany({ candidateId: id }),
      CallRecording.deleteMany({ candidateId: id }),
      LeadTransfer.deleteMany({ candidateId: id }),
      FileLogin.deleteMany({ candidateId: id }),
    ]);

    return ok({ deleted: true, id });
  } catch (err) {
    return handleApiError(err);
  }
}
