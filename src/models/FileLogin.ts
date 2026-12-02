import mongoose, { Schema, Document, Model } from "mongoose";

export const FILE_LOGIN_STATUSES = [
  "Logged In",
  "Under Process",
  "Query Raised",
  "Approved",
  "Rejected",
] as const;

export const DISBURSEMENT_STATUSES = [
  "Pending",
  "Partially Disbursed",
  "Disbursed",
  "Cancelled",
] as const;

export interface IFileLogin extends Document {
  candidateId: mongoose.Types.ObjectId;
  employeeId: mongoose.Types.ObjectId;
  bankOrNbfcName: string;
  fileNumber: string;
  productType: string;
  loginAmount: number;
  loginDate: Date;
  loginStatus: (typeof FILE_LOGIN_STATUSES)[number];
  disbursementStatus: (typeof DISBURSEMENT_STATUSES)[number];
  disbursedAmount: number;
  disbursedDate?: Date | null;
  remarks?: string;
  createdAt: Date;
  updatedAt: Date;
}

const FileLoginSchema = new Schema<IFileLogin>(
  {
    candidateId: {
      type: Schema.Types.ObjectId,
      ref: "Candidate",
      required: true,
      index: true,
    },
    employeeId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    bankOrNbfcName: { type: String, required: true, trim: true },
    fileNumber: { type: String, required: true, trim: true },
    productType: { type: String, default: "Personal Loan", trim: true },
    loginAmount: { type: Number, required: true, min: 0 },
    loginDate: { type: Date, default: Date.now, index: true },
    loginStatus: {
      type: String,
      enum: FILE_LOGIN_STATUSES,
      default: "Logged In",
      index: true,
    },
    disbursementStatus: {
      type: String,
      enum: DISBURSEMENT_STATUSES,
      default: "Pending",
      index: true,
    },
    disbursedAmount: { type: Number, default: 0, min: 0 },
    disbursedDate: { type: Date, default: null },
    remarks: { type: String, default: "", trim: true },
  },
  { timestamps: true }
);

FileLoginSchema.index({ employeeId: 1, loginDate: -1 });

export const FileLogin: Model<IFileLogin> =
  mongoose.models.FileLogin ||
  mongoose.model<IFileLogin>("FileLogin", FileLoginSchema);
