import mongoose, { Schema, Document, Model } from "mongoose";

export interface ISystemSettings extends Document {
  key: string;
  companyName: string;
  officeLocation: {
    name: string;
    address: string;
    latitude: number;
    longitude: number;
  };
  geofenceRadiusMeters: number; // 10, 20, or custom
  strictGeofence: boolean;
  blockMockLocation: boolean;
  lateThresholdMinutes: number; // 10, 15, or custom
  defaultShiftStart: string;
  defaultShiftEnd: string;
  timezoneOffsetMinutes: number;
  maxEmployeeAccounts: number; // SOW: 15 default
  allowEmployeeRecordingAccess: boolean;
  updatedAt: Date;
}

const SystemSettingsSchema = new Schema<ISystemSettings>(
  {
    key: { type: String, default: "default", unique: true },
    companyName: { type: String, default: "CRM & Calling Operations" },
    officeLocation: {
      name: { type: String, default: "Head Office" },
      address: { type: String, default: "Configure Office Address" },
      latitude: { type: Number, default: 28.6139 },
      longitude: { type: Number, default: 77.209 },
    },
    geofenceRadiusMeters: { type: Number, default: 20, min: 5, max: 5000 },
    strictGeofence: { type: Boolean, default: true },
    blockMockLocation: { type: Boolean, default: true },
    lateThresholdMinutes: { type: Number, default: 10, min: 1, max: 180 },
    defaultShiftStart: { type: String, default: "09:30" },
    defaultShiftEnd: { type: String, default: "18:30" },
    timezoneOffsetMinutes: { type: Number, default: 330 }, // IST +05:30
    maxEmployeeAccounts: { type: Number, default: 15, min: 1, max: 500 },
    allowEmployeeRecordingAccess: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export const SystemSettings: Model<ISystemSettings> =
  mongoose.models.SystemSettings ||
  mongoose.model<ISystemSettings>("SystemSettings", SystemSettingsSchema);
