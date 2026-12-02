import { NextRequest } from "next/server";
import { z } from "zod";
import mongoose from "mongoose";
import { requireAuth, requireAdmin } from "@/lib/auth";
import { Candidate, ICandidate } from "@/models/Candidate";
import { SwapShift } from "@/models/SwapShift";
import { LeadTransfer } from "@/models/LeadTransfer";
import { User } from "@/models/User";
import { ok, created, fail, handleApiError } from "@/lib/api-response";

const swapSchema = z.object({
  employee1Id: z.string().min(1),
  employee2Id: z.string().min(1),
  emp1CandidateIds: z.array(z.string()).default([]),
  emp2CandidateIds: z.array(z.string()).default([]),
  emp1Count: z.number().min(0).optional(),
  emp2Count: z.number().min(0).optional(),
  reason: z.string().min(2, "Swap reason is required"),
  notes: z.string().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const filter: Record<string, unknown> = {};
    if (user.role !== "admin") {
      filter.$or = [{ employee1Id: user._id }, { employee2Id: user._id }];
    }

    const swaps = await SwapShift.find(filter)
      .populate("employee1Id", "name employeeCode")
      .populate("employee2Id", "name employeeCode")
      .populate("initiatedBy", "name employeeCode")
      .sort({ swappedAt: -1 })
      .limit(50)
      .lean();

    return ok({ swaps });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAdmin(req);
    const body = swapSchema.parse(await req.json());

    if (body.employee1Id === body.employee2Id) {
      return fail("Select two different employees for swap shift", 400);
    }
    if (
      !mongoose.Types.ObjectId.isValid(body.employee1Id) ||
      !mongoose.Types.ObjectId.isValid(body.employee2Id)
    ) {
      return fail("Invalid employee IDs", 400);
    }

    const [emp1, emp2] = await Promise.all([
      User.findById(body.employee1Id),
      User.findById(body.employee2Id),
    ]);

    if (!emp1 || !emp2) return fail("Employee not found", 404);
    if (!emp1.isActive || !emp2.isActive) {
      return fail("Both employees must be active to perform a swap", 400);
    }

    // Resolve candidates for Emp1 -> Emp2
    const validIds1 = body.emp1CandidateIds.filter((id) =>
      mongoose.Types.ObjectId.isValid(id)
    );
    let emp1Candidates: ICandidate[] = [];
    if (validIds1.length > 0) {
      emp1Candidates = await Candidate.find({
        _id: { $in: validIds1 },
        assignedTo: emp1._id,
      });
    } else if (body.emp1Count && body.emp1Count > 0) {
      emp1Candidates = await Candidate.find({ assignedTo: emp1._id })
        .sort({ updatedAt: -1 })
        .limit(body.emp1Count);
    }

    // Resolve candidates for Emp2 -> Emp1
    const validIds2 = body.emp2CandidateIds.filter((id) =>
      mongoose.Types.ObjectId.isValid(id)
    );
    let emp2Candidates: ICandidate[] = [];
    if (validIds2.length > 0) {
      emp2Candidates = await Candidate.find({
        _id: { $in: validIds2 },
        assignedTo: emp2._id,
      });
    } else if (body.emp2Count && body.emp2Count > 0) {
      emp2Candidates = await Candidate.find({ assignedTo: emp2._id })
        .sort({ updatedAt: -1 })
        .limit(body.emp2Count);
    }

    if (emp1Candidates.length === 0 && emp2Candidates.length === 0) {
      return fail(
        "No matching assigned candidates found to exchange between these employees",
        400
      );
    }

    const ids1to2 = emp1Candidates.map((c) => c._id);
    const ids2to1 = emp2Candidates.map((c) => c._id);

    // Execute swap updates (preserves all CallLog, CallRecording, FileLogin references)
    await Promise.all([
      ids1to2.length > 0
        ? Candidate.updateMany(
            { _id: { $in: ids1to2 } },
            { $set: { assignedTo: emp2._id } }
          )
        : Promise.resolve(),
      ids2to1.length > 0
        ? Candidate.updateMany(
            { _id: { $in: ids2to1 } },
            { $set: { assignedTo: emp1._id } }
          )
        : Promise.resolve(),
    ]);

    const swapRecord = await SwapShift.create({
      employee1Id: emp1._id,
      employee2Id: emp2._id,
      initiatedBy: user._id,
      emp1ToEmp2CandidateIds: ids1to2,
      emp2ToEmp1CandidateIds: ids2to1,
      emp1ToEmp2Count: ids1to2.length,
      emp2ToEmp1Count: ids2to1.length,
      reason: body.reason.trim(),
      notes: body.notes?.trim() || "",
      status: "completed",
      swappedAt: new Date(),
    });

    // Also record individual LeadTransfer audit entries for full traceability
    const transferAudits = [
      ...emp1Candidates.map((c) => ({
        candidateId: c._id,
        fromEmployeeId: emp1._id,
        toEmployeeId: emp2._id,
        transferredBy: user._id,
        reason: `Swap Shift: ${body.reason.trim()}`,
        transferType: "bulk" as const,
        previousStatus: c.status,
      })),
      ...emp2Candidates.map((c) => ({
        candidateId: c._id,
        fromEmployeeId: emp2._id,
        toEmployeeId: emp1._id,
        transferredBy: user._id,
        reason: `Swap Shift: ${body.reason.trim()}`,
        transferType: "bulk" as const,
        previousStatus: c.status,
      })),
    ];
    if (transferAudits.length > 0) {
      await LeadTransfer.insertMany(transferAudits);
    }

    const populated = await SwapShift.findById(swapRecord._id)
      .populate("employee1Id", "name employeeCode")
      .populate("employee2Id", "name employeeCode")
      .populate("initiatedBy", "name employeeCode")
      .lean();

    return created(populated);
  } catch (err) {
    return handleApiError(err);
  }
}
