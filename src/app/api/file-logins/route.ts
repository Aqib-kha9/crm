import { NextRequest } from "next/server";
import { z } from "zod";
import mongoose from "mongoose";
import { requireAuth } from "@/lib/auth";
import {
  FileLogin,
  FILE_LOGIN_STATUSES,
  DISBURSEMENT_STATUSES,
} from "@/models/FileLogin";
import { Candidate } from "@/models/Candidate";
import { ok, created, fail, handleApiError } from "@/lib/api-response";

const createFileSchema = z.object({
  candidateId: z.string().min(1),
  employeeId: z.string().optional(),
  bankOrNbfcName: z.string().min(1, "Bank / NBFC name is required"),
  fileNumber: z.string().min(1, "File number is required"),
  productType: z.string().default("Personal Loan"),
  loginAmount: z.number().min(0),
  loginDate: z.string().optional(),
  loginStatus: z.enum(FILE_LOGIN_STATUSES).default("Logged In"),
  disbursementStatus: z.enum(DISBURSEMENT_STATUSES).default("Pending"),
  disbursedAmount: z.number().min(0).default(0),
  disbursedDate: z.string().nullable().optional(),
  remarks: z.string().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const { searchParams } = new URL(req.url);
    const employeeId = searchParams.get("employeeId");
    const loginStatus = searchParams.get("loginStatus");
    const disbursementStatus = searchParams.get("disbursementStatus");

    const filter: Record<string, unknown> = {};
    if (user.role !== "admin") {
      filter.employeeId = user._id;
    } else if (employeeId && mongoose.Types.ObjectId.isValid(employeeId)) {
      filter.employeeId = new mongoose.Types.ObjectId(employeeId);
    }

    if (loginStatus) filter.loginStatus = loginStatus;
    if (disbursementStatus) filter.disbursementStatus = disbursementStatus;

    const files = await FileLogin.find(filter)
      .populate("candidateId", "name phone city status")
      .populate("employeeId", "name employeeCode")
      .sort({ loginDate: -1 })
      .limit(100)
      .lean();

    return ok({ files });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const body = createFileSchema.parse(await req.json());

    if (!mongoose.Types.ObjectId.isValid(body.candidateId)) {
      return fail("Invalid candidateId", 400);
    }

    const candidate = await Candidate.findById(body.candidateId);
    if (!candidate) return fail("Candidate not found", 404);

    if (
      user.role !== "admin" &&
      String(candidate.assignedTo) !== String(user._id)
    ) {
      return fail("Not authorized for this candidate", 403);
    }

    const ownerId =
      user.role === "admin" &&
      body.employeeId &&
      mongoose.Types.ObjectId.isValid(body.employeeId)
        ? new mongoose.Types.ObjectId(body.employeeId)
        : user._id;

    const fileLogin = await FileLogin.create({
      candidateId: candidate._id,
      employeeId: ownerId,
      bankOrNbfcName: body.bankOrNbfcName.trim(),
      fileNumber: body.fileNumber.trim(),
      productType: body.productType.trim(),
      loginAmount: body.loginAmount,
      loginDate: body.loginDate ? new Date(body.loginDate) : new Date(),
      loginStatus: body.loginStatus,
      disbursementStatus: body.disbursementStatus,
      disbursedAmount: body.disbursedAmount,
      disbursedDate: body.disbursedDate ? new Date(body.disbursedDate) : null,
      remarks: body.remarks?.trim() || "",
    });

    candidate.status =
      body.disbursementStatus === "Disbursed" ? "Disbursed" : "File Logged In";
    await candidate.save();

    const populated = await FileLogin.findById(fileLogin._id)
      .populate("candidateId", "name phone")
      .populate("employeeId", "name employeeCode")
      .lean();

    return created(populated);
  } catch (err) {
    return handleApiError(err);
  }
}
