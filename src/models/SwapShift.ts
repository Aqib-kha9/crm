import mongoose, { Schema, Document, Model } from "mongoose";

export interface ISwapShift extends Document {
  employee1Id: mongoose.Types.ObjectId;
  employee2Id: mongoose.Types.ObjectId;
  initiatedBy: mongoose.Types.ObjectId;
  emp1ToEmp2CandidateIds: mongoose.Types.ObjectId[];
  emp2ToEmp1CandidateIds: mongoose.Types.ObjectId[];
  emp1ToEmp2Count: number;
  emp2ToEmp1Count: number;
  reason: string;
  notes?: string;
  status: "completed" | "reversed";
  reversedAt?: Date | null;
  reversedBy?: mongoose.Types.ObjectId | null;
  swappedAt: Date;
}

const SwapShiftSchema = new Schema<ISwapShift>(
  {
    employee1Id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    employee2Id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    initiatedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    emp1ToEmp2CandidateIds: [{ type: Schema.Types.ObjectId, ref: "Candidate" }],
    emp2ToEmp1CandidateIds: [{ type: Schema.Types.ObjectId, ref: "Candidate" }],
    emp1ToEmp2Count: { type: Number, default: 0 },
    emp2ToEmp1Count: { type: Number, default: 0 },
    reason: { type: String, required: true, trim: true },
    notes: { type: String, trim: true },
    status: {
      type: String,
      enum: ["completed", "reversed"],
      default: "completed",
    },
    reversedAt: { type: Date, default: null },
    reversedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    swappedAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true }
);

export const SwapShift: Model<ISwapShift> =
  mongoose.models.SwapShift ||
  mongoose.model<ISwapShift>("SwapShift", SwapShiftSchema);
