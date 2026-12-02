import mongoose, { Schema, Document, Model } from "mongoose";

export interface IGeoPoint {
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  distanceFromOfficeMeters: number;
  isMockLocation?: boolean;
  address?: string;
}

export interface IAttendance extends Document {
  employeeId: mongoose.Types.ObjectId;
  dateKey: string; // YYYY-MM-DD
  punchInTime: Date;
  punchOutTime?: Date | null;
  workingMinutes: number;
  status: "Present" | "Late" | "Half Day" | "Absent";
  isLate: boolean;
  lateByMinutes: number;
  lateThresholdApplied: number; // 10 or 15 mins
  isEarlyDeparture: boolean;
  earlyByMinutes: number;
  geofenceRadiusApplied: number; // 10 or 20 meters
  punchInLocation: IGeoPoint;
  punchOutLocation?: IGeoPoint | null;
  notes?: string;
  regularizedBy?: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const GeoPointSchema = new Schema<IGeoPoint>(
  {
    latitude: { type: Number, required: true },
    longitude: { type: Number, required: true },
    accuracyMeters: { type: Number, default: 0 },
    distanceFromOfficeMeters: { type: Number, required: true },
    isMockLocation: { type: Boolean, default: false },
    address: { type: String, default: "" },
  },
  { _id: false }
);

const AttendanceSchema = new Schema<IAttendance>(
  {
    employeeId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    dateKey: { type: String, required: true, index: true },
    punchInTime: { type: Date, required: true },
    punchOutTime: { type: Date, default: null },
    workingMinutes: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ["Present", "Late", "Half Day", "Absent"],
      default: "Present",
      index: true,
    },
    isLate: { type: Boolean, default: false, index: true },
    lateByMinutes: { type: Number, default: 0 },
    lateThresholdApplied: { type: Number, default: 10 },
    isEarlyDeparture: { type: Boolean, default: false },
    earlyByMinutes: { type: Number, default: 0 },
    geofenceRadiusApplied: { type: Number, default: 20 },
    punchInLocation: { type: GeoPointSchema, required: true },
    punchOutLocation: { type: GeoPointSchema, default: null },
    notes: { type: String, default: "" },
    regularizedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true }
);

AttendanceSchema.index({ employeeId: 1, dateKey: 1 }, { unique: true });

export const Attendance: Model<IAttendance> =
  mongoose.models.Attendance ||
  mongoose.model<IAttendance>("Attendance", AttendanceSchema);
