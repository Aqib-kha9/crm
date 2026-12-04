import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { SwapShift } from "@/models/SwapShift";
import { Candidate } from "@/models/Candidate";
import { LeadTransfer } from "@/models/LeadTransfer";
import { ok, fail, handleApiError } from "@/lib/api-response";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await requireAdmin(req);
    const { id } = await context.params;
    const swap = await SwapShift.findById(id);
    if (!swap) return fail("Swap record not found", 404);
    if (swap.status === "reversed") {
      return fail("This swap has already been reversed", 400);
    }

    const CHUNK_SIZE = 2000;
    const chunkIds = <T,>(arr: T[]) => {
      const out: T[][] = [];
      for (let i = 0; i < arr.length; i += CHUNK_SIZE) {
        out.push(arr.slice(i, i + CHUNK_SIZE));
      }
      return out;
    };

    for (const chunk of chunkIds(swap.emp1ToEmp2CandidateIds)) {
      await Candidate.updateMany(
        { _id: { $in: chunk } },
        { $set: { assignedTo: swap.employee1Id } }
      );
    }
    for (const chunk of chunkIds(swap.emp2ToEmp1CandidateIds)) {
      await Candidate.updateMany(
        { _id: { $in: chunk } },
        { $set: { assignedTo: swap.employee2Id } }
      );
    }

    swap.status = "reversed";
    swap.reversedAt = new Date();
    swap.reversedBy = user._id;
    await swap.save();

    const reverseAudits = [
      ...swap.emp1ToEmp2CandidateIds.map((cid) => ({
        candidateId: cid,
        fromEmployeeId: swap.employee2Id,
        toEmployeeId: swap.employee1Id,
        transferredBy: user._id,
        reason: `Reversed Swap #${String(swap._id).slice(-6)}`,
        transferType: "reassignment" as const,
      })),
      ...swap.emp2ToEmp1CandidateIds.map((cid) => ({
        candidateId: cid,
        fromEmployeeId: swap.employee1Id,
        toEmployeeId: swap.employee2Id,
        transferredBy: user._id,
        reason: `Reversed Swap #${String(swap._id).slice(-6)}`,
        transferType: "reassignment" as const,
      })),
    ];
    for (const auditChunk of chunkIds(reverseAudits)) {
      await LeadTransfer.insertMany(auditChunk, { ordered: false });
    }

    return ok({ reversed: true, swap });
  } catch (err) {
    return handleApiError(err);
  }
}
