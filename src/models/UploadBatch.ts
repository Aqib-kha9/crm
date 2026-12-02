import mongoose, { Schema, Document, Model } from "mongoose";

export interface IUploadErrorItem {
  rowNumber: number;
  phone?: string;
  name?: string;
  reason: string;
}

export interface IUploadBatch extends Document {
  batchName: string;
  fileName: string;
  monthKey: string; // YYYY-MM
  uploadedBy: mongoose.Types.ObjectId;
  totalRows: number;
  insertedCount: number;
  duplicateCount: number;
  errorCount: number;
  status: "processing" | "completed" | "partial" | "failed";
  allocationMode: "unassigned" | "round_robin" | "specific_employee";
  targetEmployeeIds: mongoose.Types.ObjectId[];
  importErrors: IUploadErrorItem[];
  createdAt: Date;
  updatedAt: Date;
}

const UploadBatchSchema = new Schema<IUploadBatch>(
  {
    batchName: { type: String, required: true, trim: true },
    fileName: { type: String, required: true, trim: true },
    monthKey: { type: String, required: true, index: true },
    uploadedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    totalRows: { type: Number, default: 0 },
    insertedCount: { type: Number, default: 0 },
    duplicateCount: { type: Number, default: 0 },
    errorCount: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ["processing", "completed", "partial", "failed"],
      default: "processing",
    },
    allocationMode: {
      type: String,
      enum: ["unassigned", "round_robin", "specific_employee"],
      default: "unassigned",
    },
    targetEmployeeIds: [{ type: Schema.Types.ObjectId, ref: "User" }],
    importErrors: [
      {
        rowNumber: Number,
        phone: String,
        name: String,
        reason: String,
      },
    ],
  },
  { timestamps: true }
);

export const UploadBatch: Model<IUploadBatch> =
  mongoose.models.UploadBatch ||
  mongoose.model<IUploadBatch>("UploadBatch", UploadBatchSchema);
