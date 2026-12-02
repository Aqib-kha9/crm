"use client";

import React, { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { Upload, Download, Trash2, Mic, Headphones } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Modal } from "@/components/Modal";
import { AvatarInitials, EmptyState, SurfaceCard } from "@/components/UiPrimitives";
import {
  api,
  formatDateTime,
  uploadAudioToCloudinary,
} from "@/lib/client-api";

interface RecordingRow {
  _id: string;
  candidateId?: { _id: string; name: string; phone: string };
  employeeId?: { name: string; employeeCode: string };
  audioUrl: string;
  originalFileName: string;
  durationSeconds: number;
  fileSizeBytes: number;
  recordedAt: string;
  remarks?: string;
}

interface CandidateLite {
  _id: string;
  name: string;
  phone: string;
}

export default function RecordingsPage() {
  const [recordings, setRecordings] = useState<RecordingRow[]>([]);
  const [candidates, setCandidates] = useState<CandidateLite[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [uploadOpen, setUploadOpen] = useState(false);
  const [selectedCandidateId, setSelectedCandidateId] = useState("");
  const [remarks, setRemarks] = useState("");
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [recRes, candRes] = await Promise.all([
        api.get<{ recordings: RecordingRow[] }>("/api/recordings"),
        api.get<{ candidates: CandidateLite[] }>("/api/candidates?limit=100"),
      ]);
      setRecordings(recRes.recordings);
      setCandidates(candRes.candidates);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load recordings");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!audioFile || !selectedCandidateId) return;
    setUploading(true);
    try {
      const uploaded = await uploadAudioToCloudinary(audioFile);
      await api.post("/api/recordings", {
        candidateId: selectedCandidateId,
        audioUrl: uploaded.secureUrl,
        cloudinaryPublicId: uploaded.publicId,
        durationSeconds: uploaded.duration,
        fileSizeBytes: uploaded.bytes,
        mimeType: audioFile.type || "audio/mpeg",
        originalFileName: audioFile.name,
        remarks,
      });
      setUploadOpen(false);
      setAudioFile(null);
      setRemarks("");
      loadData();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const deleteRecording = async (id: string) => {
    if (!confirm("Delete this call recording permanently?")) return;
    await api.delete(`/api/recordings/${id}`);
    loadData();
  };

  return (
    <AppShell
      title="Call Recording Vault"
      subtitle="Stream, download, and manage candidate conversation audio stored on Cloudinary"
      actions={
        <button
          onClick={() => setUploadOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 text-white text-xs font-bold hover:from-indigo-700 hover:to-violet-700 shadow-sm cursor-pointer"
        >
          <Upload className="w-4 h-4" />
          Upload Recording
        </button>
      }
    >
      {error && (
        <div className="mb-4 p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-semibold">
          {error}
        </div>
      )}

      <div className="space-y-3">
        {loading ? (
          <SurfaceCard className="p-12 text-center text-slate-400 text-xs">
            Loading audio vault...
          </SurfaceCard>
        ) : recordings.length === 0 ? (
          <SurfaceCard>
            <EmptyState
              icon={Headphones}
              title="No call recordings yet"
              description="Upload recordings manually or auto-sync them from the Flutter Android app."
              action={
                <button
                  onClick={() => setUploadOpen(true)}
                  className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold"
                >
                  + Upload Recording
                </button>
              }
            />
          </SurfaceCard>
        ) : (
          recordings.map((r) => (
            <SurfaceCard
              key={r._id}
              className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:border-indigo-200 transition"
            >
              <div className="flex items-start gap-3.5">
                <AvatarInitials
                  name={r.candidateId?.name || "Audio"}
                  size="lg"
                />
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    {r.candidateId ? (
                      <Link
                        href={`/candidates/${r.candidateId._id}`}
                        className="font-bold text-slate-900 hover:text-indigo-600 text-sm"
                      >
                        {r.candidateId.name}{" "}
                        <span className="font-mono text-xs text-slate-500 font-normal">
                          ({r.candidateId.phone})
                        </span>
                      </Link>
                    ) : (
                      <span className="font-bold text-slate-900 text-sm">
                        Candidate
                      </span>
                    )}
                    <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700">
                      {r.employeeId?.name}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1 flex items-center gap-1.5">
                    <Mic className="w-3.5 h-3.5 text-teal-600" />
                    {r.originalFileName} • {formatDateTime(r.recordedAt)} •{" "}
                    {Math.round((r.fileSizeBytes || 0) / 1024)} KB
                  </p>
                  {r.remarks && (
                    <p className="text-xs text-slate-700 mt-1">{r.remarks}</p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <audio controls src={r.audioUrl} className="h-9 max-w-full" />
                <a
                  href={r.audioUrl}
                  download={r.originalFileName}
                  target="_blank"
                  rel="noreferrer"
                  className="p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700"
                  title="Download Audio"
                >
                  <Download className="w-4 h-4" />
                </a>
                <button
                  onClick={() => deleteRecording(r._id)}
                  className="p-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer"
                  title="Delete Recording"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </SurfaceCard>
          ))
        )}
      </div>

      <Modal
        open={uploadOpen}
        onClose={() => !uploading && setUploadOpen(false)}
        title="Upload Call Recording"
        subtitle="Direct signed upload to Cloudinary — bypasses Vercel payload limits"
      >
        <form onSubmit={handleUpload} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Candidate *
            </label>
            <select
              required
              value={selectedCandidateId}
              onChange={(e) => setSelectedCandidateId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
            >
              <option value="">Select Candidate</option>
              {candidates.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name} ({c.phone})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Audio File (MP3 / WAV / M4A / AMR) *
            </label>
            <input
              type="file"
              required
              accept="audio/*"
              onChange={(e) => setAudioFile(e.target.files?.[0] || null)}
              className="block w-full text-sm text-slate-600 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-indigo-50 file:text-indigo-700"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Remarks
            </label>
            <input
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Optional note..."
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="submit"
              disabled={uploading}
              className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-bold disabled:opacity-50"
            >
              {uploading ? "Uploading to Cloudinary..." : "Upload & Save"}
            </button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
