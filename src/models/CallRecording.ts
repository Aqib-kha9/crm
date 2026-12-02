import mongoose, { Schema, Document, Model } from "mongoose";

export interface ICallRecording extends Document {
  candidateId: mongoose.Types.ObjectId;
  callLogId?: mongoose.Types.ObjectId | null;
  employeeId: mongoose.Types.ObjectId;
  audioUrl: string;
  cloudinaryPublicId?: string;
  durationSeconds: number;
  fileSizeBytes: number;
  mimeType: string;
  originalFileName: string;
  recordedAt: Date;
  remarks?: string;
  createdAt: Date;
  updatedAt: Date;
}

const CallRecordingSchema = new Schema<ICallRecording>(
  {
    candidateId: {
      type: Schema.Types.ObjectId,
      ref: "Candidate",
      required: true,
      index: true,
    },
    callLogId: {
      type: Schema.Types.ObjectId,
      ref: "CallLog",
      default: null,
    },
    employeeId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    audioUrl: { type: String, required: true },
    cloudinaryPublicId: { type: String, default: "" },
    durationSeconds: { type: Number, default: 0 },
    fileSizeBytes: { type: Number, default: 0 },
    mimeType: { type: String, default: "audio/mpeg" },
    originalFileName: { type: String, default: "recording.mp3" },
    recordedAt: { type: Date, default: Date.now, index: true },
    remarks: { type: String, default: "", trim: true },
  },
  { timestamps: true }
);

CallRecordingSchema.index({ employeeId: 1, recordedAt: -1 });

export const CallRecording: Model<ICallRecording> =
  mongoose.models.CallRecording ||
  mongoose.model<ICallRecording>("CallRecording", CallRecordingSchema);
