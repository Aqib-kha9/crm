import { NextRequest } from "next/server";
import { z } from "zod";
import mongoose from "mongoose";
import { requireAdmin } from "@/lib/auth";
import { Candidate } from "@/models/Candidate";
import {
  buildCandidateFilter,
  cascadeDeleteCandidatesByIds,
} from "@/lib/candidate-query";
import { ok, fail, handleApiError } from "@/lib/api-response";

const bulkDeleteSchema = z.object({
  mode: z.enum(["selected", "filter", "all_unassigned"]),
  ids: z.array(z.string()).default([]),
  filter: z
    .object({
      search: z.string().optional(),
      status: z.string().optional(),
      assignedTo: z.string().optional(),
      monthKey: z.string().optional(),
      dateKey: z.string().optional(),
      uploadBatchId: z.string().optional(),
    })
    .optional(),
});

/**
 * Production bulk delete endpoint supporting deleting selected rows,
 * entire unassigned pool, or all leads matching current search/filters.
 */
export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAdmin(req);
    const body = bulkDeleteSchema.parse(await req.json());

    let candidateIds: mongoose.Types.ObjectId[] = [];

    if (body.mode === "selected") {
      candidateIds = body.ids
        .filter((id) => mongoose.Types.ObjectId.isValid(id))
        .map((id) => new mongoose.Types.ObjectId(id));
    } else if (body.mode === "all_unassigned") {
      const docs = await Candidate.find({ assignedTo: null })
        .select("_id")
        .lean();
      candidateIds = docs.map((d) => d._id as mongoose.Types.ObjectId);
    } else {
      const filter = buildCandidateFilter(
        body.filter || {},
        "admin",
        user._id as mongoose.Types.ObjectId
      );
      const docs = await Candidate.find(filter).select("_id").lean();
      candidateIds = docs.map((d) => d._id as mongoose.Types.ObjectId);
    }

    if (candidateIds.length === 0) {
      return fail("No matching candidates found to delete", 400);
    }

    const deletedCount = await cascadeDeleteCandidatesByIds(candidateIds);
    return ok({ deletedCount });
  } catch (err) {
    return handleApiError(err);
  }
}
