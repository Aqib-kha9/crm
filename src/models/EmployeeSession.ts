import mongoose, { Schema, Document, Model } from "mongoose";

export const SESSION_STATUSES = [
  "pending",
  "active",
  "rejected",
  "logged_out",
  "force_logged_out",
  "expired",
] as const;

export type SessionStatus = (typeof SESSION_STATUSES)[number];

export interface IEmployeeSession extends Document {
  employeeId: mongoose.Types.ObjectId;
  platform: "mobile" | "web";
  deviceInfo: string;
  ipAddress: string;
  status: SessionStatus;
  secretCode: string;
  requestedAt: Date;
  approvedAt?: Date | null;
  approvedBy?: mongoose.Types.ObjectId | null;
  rejectedAt?: Date | null;
  rejectedBy?: mongoose.Types.ObjectId | null;
  rejectionReason?: string;
  loggedOutAt?: Date | null;
  loggedOutBy?: mongoose.Types.ObjectId | null;
  logoutReason?: string;
  lastActiveAt?: Date | null;
  durationSeconds: number;
  createdAt: Date;
  updatedAt: Date;
}

const EmployeeSessionSchema = new Schema<IEmployeeSession>(
  {
    employeeId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    platform: {
      type: String,
      enum: ["mobile", "web"],
      default: "mobile",
      index: true,
    },
    deviceInfo: { type: String, default: "Android Mobile App", trim: true },
    ipAddress: { type: String, default: "", trim: true },
    status: {
      type: String,
      enum: SESSION_STATUSES,
      default: "pending",
      index: true,
    },
    secretCode: { type: String, required: true },
    requestedAt: { type: Date, default: Date.now, index: true },
    approvedAt: { type: Date, default: null },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    rejectedAt: { type: Date, default: null },
    rejectedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    rejectionReason: { type: String, default: "" },
    loggedOutAt: { type: Date, default: null },
    loggedOutBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    logoutReason: { type: String, default: "" },
    lastActiveAt: { type: Date, default: null },
    durationSeconds: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

EmployeeSessionSchema.index({ employeeId: 1, status: 1, requestedAt: -1 });
EmployeeSessionSchema.index({ status: 1, requestedAt: -1 });

export const EmployeeSession: Model<IEmployeeSession> =
  mongoose.models.EmployeeSession ||
  mongoose.model<IEmployeeSession>("EmployeeSession", EmployeeSessionSchema);
