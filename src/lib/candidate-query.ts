import mongoose from "mongoose";
import { Candidate, CANDIDATE_STATUSES } from "@/models/Candidate";
import { CallLog } from "@/models/CallLog";
import { CallRecording } from "@/models/CallRecording";
import { FileLogin } from "@/models/FileLogin";
import { LeadTransfer } from "@/models/LeadTransfer";
import { SwapShift } from "@/models/SwapShift";

export interface CandidateFilterInput {
  search?: string;
  status?: string;
  assignedTo?: string;
  monthKey?: string;
  dateKey?: string;
  uploadBatchId?: string;
  followUpOnly?: boolean;
}

/**
 * Builds a MongoDB filter for Candidate queries supporting admin views
 * (unassigned pool, assigned pool, specific employee, batch, status, dates, and search).
 */
export function buildCandidateFilter(
  params: CandidateFilterInput,
  role: "admin" | "employee",
  userId: mongoose.Types.ObjectId
): Record<string, unknown> {
  const filter: Record<string, unknown> = {};

  if (role !== "admin") {
    filter.assignedTo = userId;
  } else if (params.assignedTo === "unassigned") {
    filter.assignedTo = null;
  } else if (params.assignedTo === "assigned") {
    filter.assignedTo = { $ne: null };
  } else if (params.assignedTo && mongoose.Types.ObjectId.isValid(params.assignedTo)) {
    filter.assignedTo = new mongoose.Types.ObjectId(params.assignedTo);
  }

  if (
    params.status &&
    CANDIDATE_STATUSES.includes(params.status as (typeof CANDIDATE_STATUSES)[number])
  ) {
    filter.status = params.status;
  }

  if (params.monthKey) {
    filter.monthKey = params.monthKey;
  }

  if (params.uploadBatchId && mongoose.Types.ObjectId.isValid(params.uploadBatchId)) {
    filter.uploadBatchId = new mongoose.Types.ObjectId(params.uploadBatchId);
  }

  if (params.dateKey && /^\d{4}-\d{2}-\d{2}$/.test(params.dateKey)) {
    const tzOffsetMs = 330 * 60 * 1000;
    const start = new Date(
      new Date(`${params.dateKey}T00:00:00.000Z`).getTime() - tzOffsetMs
    );
    const end = new Date(
      new Date(`${params.dateKey}T23:59:59.999Z`).getTime() - tzOffsetMs
    );
    filter.createdAt = { $gte: start, $lte: end };
  }

  if (params.followUpOnly) {
    filter.nextFollowUpAt = { $ne: null };
  }

  const search = (params.search || "").trim();
  if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const isDigitsOnly = /^\d{4,}$/.test(search);
    if (isDigitsOnly) {
      // Prefix-anchored phone query leverages unique { phone: 1 } index on 60k+ docs
      filter.$or = [
        { phone: new RegExp(`^${escaped}`) },
        { phone: new RegExp(escaped) },
        { alternatePhone: new RegExp(escaped) },
      ];
    } else {
      const regex = new RegExp(escaped, "i");
      filter.$or = [
        { name: regex },
        { phone: regex },
        { alternatePhone: regex },
        { email: regex },
        { city: regex },
      ];
    }
  }

  return filter;
}

/**
 * Deletes candidates and all linked child records in safe 5,000-ID batches
 * so bulk deletions of 10k-60k leads stay fast and within MongoDB BSON limits.
 */
export async function cascadeDeleteCandidatesByIds(
  candidateIds: mongoose.Types.ObjectId[]
): Promise<number> {
  if (candidateIds.length === 0) return 0;

  let totalDeleted = 0;
  const CHUNK_SIZE = 5000;

  for (let i = 0; i < candidateIds.length; i += CHUNK_SIZE) {
    const chunk = candidateIds.slice(i, i + CHUNK_SIZE);
    const [res] = await Promise.all([
      Candidate.deleteMany({ _id: { $in: chunk } }),
      CallLog.deleteMany({ candidateId: { $in: chunk } }),
      CallRecording.deleteMany({ candidateId: { $in: chunk } }),
      LeadTransfer.deleteMany({ candidateId: { $in: chunk } }),
      FileLogin.deleteMany({ candidateId: { $in: chunk } }),
      SwapShift.updateMany(
        {
          $or: [
            { emp1ToEmp2CandidateIds: { $in: chunk } },
            { emp2ToEmp1CandidateIds: { $in: chunk } },
          ],
        },
        {
          $pull: {
            emp1ToEmp2CandidateIds: { $in: chunk },
            emp2ToEmp1CandidateIds: { $in: chunk },
          },
        }
      ),
    ]);
    totalDeleted += res.deletedCount || 0;
  }

  return totalDeleted;
}
