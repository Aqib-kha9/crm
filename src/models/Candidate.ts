import mongoose, { Schema, Document, Model } from "mongoose";

export const CANDIDATE_STATUSES = [
  "New",
  "Received",
  "Not Received",
  "Busy",
  "Switched Off",
  "Call Back",
  "Interested",
  "Not Interested",
  "File Logged In",
  "Disbursed",
  "Other",
] as const;

export type CandidateStatus = (typeof CANDIDATE_STATUSES)[number];

export interface ICandidate extends Document {
  name: string;
  phone: string;
  alternatePhone?: string;
  email?: string;
  city?: string;
  state?: string;
  source?: string;
  productType?: string;
  requestedAmount?: number;
  status: CandidateStatus;
  assignedTo?: mongoose.Types.ObjectId | null;
  uploadBatchId?: mongoose.Types.ObjectId | null;
  monthKey: string; // YYYY-MM
  lastCallAt?: Date | null;
  lastCallStatus?: string;
  nextFollowUpAt?: Date | null;
  totalCalls: number;
  notes?: string;
  createdBy?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const CandidateSchema = new Schema<ICandidate>(
  {
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true, index: true },
    alternatePhone: { type: String, trim: true },
    email: { type: String, trim: true, lowercase: true },
    city: { type: String, trim: true },
    state: { type: String, trim: true },
    source: { type: String, default: "Excel Upload", trim: true },
    productType: { type: String, default: "", trim: true },
    requestedAmount: { type: Number, default: 0 },
    status: {
      type: String,
      enum: CANDIDATE_STATUSES,
      default: "New",
      index: true,
    },
    assignedTo: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    uploadBatchId: {
      type: Schema.Types.ObjectId,
      ref: "UploadBatch",
      default: null,
      index: true,
    },
    monthKey: { type: String, required: true, index: true },
    lastCallAt: { type: Date, default: null },
    lastCallStatus: { type: String },
    nextFollowUpAt: { type: Date, default: null, index: true },
    totalCalls: { type: Number, default: 0 },
    notes: { type: String, trim: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

// Optimized compound indexes for 60,000+ monthly records
CandidateSchema.index({ phone: 1 }, { unique: true });
CandidateSchema.index({ assignedTo: 1, status: 1, updatedAt: -1 });
CandidateSchema.index({ assignedTo: 1, createdAt: -1 });
CandidateSchema.index({ uploadBatchId: 1, assignedTo: 1, _id: 1 });
CandidateSchema.index({ monthKey: 1, assignedTo: 1, status: 1 });
CandidateSchema.index({ nextFollowUpAt: 1, assignedTo: 1 });
CandidateSchema.index({ createdAt: -1 });

export const Candidate: Model<ICandidate> =
  mongoose.models.Candidate ||
  mongoose.model<ICandidate>("Candidate", CandidateSchema);
