import mongoose, { Schema, Document, Model } from "mongoose";

export interface ILeadTransfer extends Document {
  candidateId: mongoose.Types.ObjectId;
  fromEmployeeId?: mongoose.Types.ObjectId | null;
  toEmployeeId?: mongoose.Types.ObjectId | null;
  transferredBy: mongoose.Types.ObjectId;
  reason: string;
  transferType: "individual" | "bulk" | "reassignment" | "initial_allocation" | "unassign";
  previousStatus?: string;
  transferredAt: Date;
}

const LeadTransferSchema = new Schema<ILeadTransfer>(
  {
    candidateId: {
      type: Schema.Types.ObjectId,
      ref: "Candidate",
      required: true,
      index: true,
    },
    fromEmployeeId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    toEmployeeId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    transferredBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    reason: { type: String, required: true, trim: true },
    transferType: {
      type: String,
      enum: ["individual", "bulk", "reassignment", "initial_allocation", "unassign"],
      default: "individual",
    },
    previousStatus: { type: String },
    transferredAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true }
);

export const LeadTransfer: Model<ILeadTransfer> =
  mongoose.models.LeadTransfer ||
  mongoose.model<ILeadTransfer>("LeadTransfer", LeadTransferSchema);
