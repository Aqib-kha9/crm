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
import { User } from "@/models/User";
import { getLocalDateKey } from "@/lib/geo";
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

const IST_OFFSET_MS = 330 * 60 * 1000;

function istDayStart(dateKey: string): Date {
  return new Date(new Date(`${dateKey}T00:00:00.000Z`).getTime() - IST_OFFSET_MS);
}

function istDayEnd(dateKey: string): Date {
  return new Date(new Date(`${dateKey}T23:59:59.999Z`).getTime() - IST_OFFSET_MS);
}

const SORT_MAP: Record<string, Record<string, 1 | -1>> = {
  newest: { loginDate: -1, _id: -1 },
  oldest: { loginDate: 1, _id: 1 },
  login_amt: { loginAmount: -1, loginDate: -1 },
  disbursed_amt: { disbursedAmount: -1, loginDate: -1 },
};

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const { searchParams } = new URL(req.url);

    const page = Math.max(1, Number(searchParams.get("page") || 1));
    const exportAll =
      searchParams.get("exportAll") === "true" && user.role === "admin";
    const limit = exportAll
      ? 10000
      : Math.min(250, Math.max(1, Number(searchParams.get("limit") || 50)));

    const employeeId = searchParams.get("employeeId");
    const employeeIdsParam = searchParams.get("employeeIds") || "";
    const loginStatus = searchParams.get("loginStatus") || "";
    const disbursementStatus = searchParams.get("disbursementStatus") || "";
    const bank = (searchParams.get("bank") || "").trim();
    const productType = (searchParams.get("productType") || "").trim();
    const search = (searchParams.get("search") || "").trim();
    const datePreset = searchParams.get("datePreset") || "";
    const monthKey = searchParams.get("monthKey") || "";
    const dateKey = searchParams.get("dateKey") || "";
    const fromDate = searchParams.get("fromDate") || "";
    const toDate = searchParams.get("toDate") || "";
    const sortBy = searchParams.get("sortBy") || "newest";
    const includeStats = searchParams.get("includeStats") === "true";

    const filter: Record<string, unknown> = {};

    const parsedEmpOids = employeeIdsParam
      .split(",")
      .map((s) => s.trim())
      .filter((s) => mongoose.Types.ObjectId.isValid(s))
      .map((s) => new mongoose.Types.ObjectId(s));

    if (user.role !== "admin") {
      filter.employeeId = user._id;
    } else if (parsedEmpOids.length > 0) {
      filter.employeeId =
        parsedEmpOids.length === 1 ? parsedEmpOids[0] : { $in: parsedEmpOids };
    } else if (employeeId && mongoose.Types.ObjectId.isValid(employeeId)) {
      filter.employeeId = new mongoose.Types.ObjectId(employeeId);
    }

    if (loginStatus) filter.loginStatus = loginStatus;
    if (disbursementStatus) filter.disbursementStatus = disbursementStatus;
    if (bank) {
      filter.bankOrNbfcName = new RegExp(
        bank.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        "i"
      );
    }
    if (productType) {
      filter.productType = new RegExp(
        productType.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        "i"
      );
    }

    // Date-wise filtering on loginDate (IST aligned)
    const todayKey = getLocalDateKey();
    if (dateKey && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      filter.loginDate = {
        $gte: istDayStart(dateKey),
        $lte: istDayEnd(dateKey),
      };
    } else if (fromDate || toDate) {
      const range: Record<string, Date> = {};
      if (fromDate && /^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
        range.$gte = istDayStart(fromDate);
      }
      if (toDate && /^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
        range.$lte = istDayEnd(toDate);
      }
      if (Object.keys(range).length > 0) filter.loginDate = range;
    } else if (monthKey && /^\d{4}-\d{2}$/.test(monthKey)) {
      const [yStr, mStr] = monthKey.split("-");
      const lastDay = new Date(Number(yStr), Number(mStr), 0).getDate();
      filter.loginDate = {
        $gte: istDayStart(`${monthKey}-01`),
        $lte: istDayEnd(`${monthKey}-${String(lastDay).padStart(2, "0")}`),
      };
    } else if (datePreset === "today") {
      filter.loginDate = {
        $gte: istDayStart(todayKey),
        $lte: istDayEnd(todayKey),
      };
    } else if (datePreset === "yesterday") {
      const yKey = getLocalDateKey(new Date(Date.now() - 86400000));
      filter.loginDate = {
        $gte: istDayStart(yKey),
        $lte: istDayEnd(yKey),
      };
    } else if (datePreset === "last7days") {
      const wKey = getLocalDateKey(new Date(Date.now() - 6 * 86400000));
      filter.loginDate = {
        $gte: istDayStart(wKey),
        $lte: istDayEnd(todayKey),
      };
    } else if (datePreset === "thisMonth") {
      filter.loginDate = {
        $gte: istDayStart(`${todayKey.slice(0, 7)}-01`),
        $lte: istDayEnd(todayKey),
      };
    }

    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escaped, "i");
      const matchedCands = await Candidate.find({
        $or: [{ name: regex }, { phone: regex }, { city: regex }],
      })
        .select("_id")
        .limit(500)
        .lean();
      const candIds = matchedCands.map((c) => c._id);

      filter.$or = [
        { fileNumber: regex },
        { bankOrNbfcName: regex },
        { productType: regex },
        { remarks: regex },
        ...(candIds.length > 0 ? [{ candidateId: { $in: candIds } }] : []),
      ];
    }

    const sortSpec = SORT_MAP[sortBy] || SORT_MAP.newest;
    const skip = exportAll ? 0 : (page - 1) * limit;

    const [files, total, employees, banks, statsAgg] = await Promise.all([
      FileLogin.find(filter)
        .populate("candidateId", "name phone city status productType requestedAmount")
        .populate("employeeId", "name employeeCode")
        .sort(sortSpec)
        .skip(skip)
        .limit(limit)
        .lean(),
      FileLogin.countDocuments(filter),
      includeStats && user.role === "admin"
        ? User.find({ role: "employee" })
            .select("name employeeCode isActive")
            .sort({ name: 1 })
            .lean()
        : Promise.resolve([]),
      includeStats
        ? FileLogin.distinct("bankOrNbfcName")
        : Promise.resolve([]),
      includeStats
        ? FileLogin.aggregate([
            { $match: filter },
            {
              $group: {
                _id: null,
                totalLoginAmount: { $sum: "$loginAmount" },
                totalDisbursedAmount: { $sum: "$disbursedAmount" },
                disbursedCount: {
                  $sum: {
                    $cond: [{ $eq: ["$disbursementStatus", "Disbursed"] }, 1, 0],
                  },
                },
                approvedCount: {
                  $sum: {
                    $cond: [{ $eq: ["$loginStatus", "Approved"] }, 1, 0],
                  },
                },
                pendingOrQueryCount: {
                  $sum: {
                    $cond: [
                      {
                        $in: [
                          "$loginStatus",
                          ["Logged In", "Under Process", "Query Raised"],
                        ],
                      },
                      1,
                      0,
                    ],
                  },
                },
              },
            },
          ])
        : Promise.resolve([]),
    ]);

    const responseData: Record<string, unknown> = {
      files,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };

    if (includeStats) {
      const aggRow = (statsAgg as Array<{
        totalLoginAmount?: number;
        totalDisbursedAmount?: number;
        disbursedCount?: number;
        approvedCount?: number;
        pendingOrQueryCount?: number;
      }>)[0];

      responseData.employees = employees;
      responseData.banks = (banks as string[]).filter(Boolean).sort();
      responseData.stats = {
        totalFiles: total,
        totalLoginAmount: aggRow?.totalLoginAmount ?? 0,
        totalDisbursedAmount: aggRow?.totalDisbursedAmount ?? 0,
        disbursedCount: aggRow?.disbursedCount ?? 0,
        approvedCount: aggRow?.approvedCount ?? 0,
        pendingOrQueryCount: aggRow?.pendingOrQueryCount ?? 0,
      };
    }

    return ok(responseData);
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
        : candidate.assignedTo || user._id;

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
      disbursedDate:
        body.disbursedDate
          ? new Date(body.disbursedDate)
          : body.disbursementStatus === "Disbursed"
            ? new Date()
            : null,
      remarks: body.remarks?.trim() || "",
    });

    candidate.status =
      body.disbursementStatus === "Disbursed" ? "Disbursed" : "File Logged In";
    if (body.productType.trim()) {
      candidate.productType = body.productType.trim();
    }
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
