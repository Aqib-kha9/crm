import mongoose, { Schema, Document, Model } from "mongoose";

export interface IUser extends Document {
  name: string;
  email: string;
  phone: string;
  passwordHash: string;
  role: "admin" | "employee";
  employeeCode: string;
  department?: string;
  designation?: string;
  isActive: boolean;
  shiftStart: string;
  shiftEnd: string;
  lastLoginAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    phone: { type: String, required: true, trim: true },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: ["admin", "employee"],
      default: "employee",
      index: true,
    },
    employeeCode: { type: String, required: true, unique: true, trim: true },
    department: { type: String, default: "Sales & Calling", trim: true },
    designation: { type: String, default: "Telecaller", trim: true },
    isActive: { type: Boolean, default: true, index: true },
    shiftStart: { type: String, default: "09:30" },
    shiftEnd: { type: String, default: "18:30" },
    lastLoginAt: { type: Date },
  },
  { timestamps: true }
);

export const User: Model<IUser> =
  mongoose.models.User || mongoose.model<IUser>("User", UserSchema);
