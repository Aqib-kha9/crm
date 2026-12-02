import { NextRequest } from "next/server";
import { z } from "zod";
import mongoose from "mongoose";
import { requireAuth, requireAdmin } from "@/lib/auth";
import { Candidate } from "@/models/Candidate";
import { LeadTransfer } from "@/models/LeadTransfer";
import { User } from "@/models/User";
import { ok, created, fail, handleApiError } from "@/lib/api-response";

const transferSchema = z.object({
  candidateIds: z.array(z.string()).min(1, "Select at least one candidate"),
  toEmployeeId: z.string().min(1, "Destination employee is required"),
  reason: z.string().min(2, "Transfer reason is required"),
  transferType: z
    .enum(["individual", "bulk", "reassignment", "initial_allocation"])
    .optional(),
});

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const { searchParams } = new URL(req.url);
    const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit") || 50)));
    const employeeId = searchParams.get("employeeId");

    const filter: Record<string, unknown> = {};
    if (user.role !== "admin") {
      filter.$or = [
        { fromEmployeeId: user._id },
        { toEmployeeId: user._id },
      ];
    } else if (employeeId && mongoose.Types.ObjectId.isValid(employeeId)) {
      const oid = new mongoose.Types.ObjectId(employeeId);
      filter.$or = [{ fromEmployeeId: oid }, { toEmployeeId: oid }];
    }

    const [transfers, employeeCounts] = await Promise.all([
      LeadTransfer.find(filter)
        .populate("candidateId", "name phone status")
        .populate("fromEmployeeId", "name employeeCode")
        .populate("toEmployeeId", "name employeeCode")
        .populate("transferredBy", "name employeeCode")
        .sort({ transferredAt: -1 })
        .limit(limit)
        .lean(),
      user.role === "admin"
        ? Candidate.aggregate([
            { $match: { assignedTo: { $ne: null } } },
            { $group: { _id: "$assignedTo", count: { $sum: 1 } } },
          ])
        : Promise.resolve([]),
    ]);

    return ok({ transfers, employeeCounts });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAdmin(req);
    const body = transferSchema.parse(await req.json());

    if (!mongoose.Types.ObjectId.isValid(body.toEmployeeId)) {
      return fail("Invalid destination employee ID", 400);
    }

    const destEmployee = await User.findById(body.toEmployeeId);
    if (!destEmployee || !destEmployee.isActive) {
      return fail("Destination employee not found or is inactive", 400);
    }

    const validIds = body.candidateIds
      .filter((id) => mongoose.Types.ObjectId.isValid(id))
      .map((id) => new mongoose.Types.ObjectId(id));

    if (validIds.length === 0) {
      return fail("No valid candidate IDs provided", 400);
    }

    const candidates = await Candidate.find({ _id: { $in: validIds } });
    if (candidates.length === 0) {
      return fail("No matching candidates found", 404);
    }

    const inferredType =
      body.transferType ||
      (candidates.length > 1 ? "bulk" : "individual");

    const transferDocs = candidates
      .filter((c) => String(c.assignedTo) !== String(destEmployee._id))
      .map((c) => ({
        candidateId: c._id,
        fromEmployeeId: c.assignedTo || null,
        toEmployeeId: destEmployee._id,
        transferredBy: user._id,
        reason: body.reason.trim(),
        transferType: c.assignedTo ? inferredType : "initial_allocation",
        previousStatus: c.status,
        transferredAt: new Date(),
      }));

    if (transferDocs.length === 0) {
      return fail(
        "All selected candidates are already assigned to this employee",
        400
      );
    }

    await Candidate.updateMany(
      { _id: { $in: transferDocs.map((d) => d.candidateId) } },
      { $set: { assignedTo: destEmployee._id } }
    );

    const inserted = await LeadTransfer.insertMany(transferDocs);

    // Return updated counts
    const updatedCounts = await Candidate.aggregate([
      { $match: { assignedTo: { $ne: null } } },
      { $group: { _id: "$assignedTo", count: { $sum: 1 } } },
    ]);

    return created({
      transferredCount: inserted.length,
      toEmployee: {
        _id: String(destEmployee._id),
        name: destEmployee.name,
        employeeCode: destEmployee.employeeCode,
      },
      employeeCounts: updatedCounts,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
