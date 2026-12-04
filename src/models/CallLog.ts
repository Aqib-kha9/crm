import mongoose, { Schema, Document, Model } from "mongoose";

export const CALL_STATUSES = [
  "Received",
  "Not Received",
  "Busy",
  "Switched Off",
  "Call Back",
  "Interested",
  "Not Interested",
  "Other",
] as const;

export type CallStatus = (typeof CALL_STATUSES)[number];

export interface ICallLog extends Document {
  candidateId: mongoose.Types.ObjectId;
  employeeId: mongoose.Types.ObjectId;
  callStatus: CallStatus;
  productType?: string;
  requestedAmount?: number;
  remarks: string;
  callStartedAt: Date;
  callEndedAt?: Date | null;
  durationSeconds: number;
  source: "manual" | "android_call_log" | "dialer";
  followUpDate?: Date | null;
  followUpNotes?: string;
  followUpCompleted: boolean;
  recordingId?: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const CallLogSchema = new Schema<ICallLog>(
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
    callStatus: {
      type: String,
      enum: CALL_STATUSES,
      required: true,
      index: true,
    },
    productType: { type: String, default: "", trim: true },
    requestedAmount: { type: Number, default: 0, min: 0 },
    remarks: { type: String, default: "", trim: true },
    callStartedAt: { type: Date, default: Date.now, index: true },
    callEndedAt: { type: Date, default: null },
    durationSeconds: { type: Number, default: 0, min: 0 },
    source: {
      type: String,
      enum: ["manual", "android_call_log", "dialer"],
      default: "manual",
    },
    followUpDate: { type: Date, default: null, index: true },
    followUpNotes: { type: String, default: "", trim: true },
    followUpCompleted: { type: Boolean, default: false },
    recordingId: {
      type: Schema.Types.ObjectId,
      ref: "CallRecording",
      default: null,
    },
  },
  { timestamps: true }
);

CallLogSchema.index({ employeeId: 1, callStartedAt: -1 });
CallLogSchema.index({ candidateId: 1, callStartedAt: -1 });

export const CallLog: Model<ICallLog> =
  mongoose.models.CallLog || mongoose.model<ICallLog>("CallLog", CallLogSchema);
