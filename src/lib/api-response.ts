import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AuthError } from "@/lib/auth";

export function ok<T>(data: T, status = 200) {
  return NextResponse.json({ success: true, data }, { status });
}

export function created<T>(data: T) {
  return NextResponse.json({ success: true, data }, { status: 201 });
}

export function fail(message: string, status = 400, details?: unknown) {
  return NextResponse.json(
    {
      success: false,
      error: message,
      ...(details !== undefined ? { details } : {}),
    },
    { status }
  );
}

export function handleApiError(err: unknown) {
  if (err instanceof AuthError) {
    return fail(err.message, err.status);
  }
  if (err instanceof ZodError) {
    return fail(
      err.issues[0]?.message || "Validation failed",
      400,
      err.issues.map((i) => ({ path: i.path.join("."), message: i.message }))
    );
  }
  const maybeMongo = err as { code?: number; name?: string };
  if (maybeMongo?.code === 11000) {
    return fail("Duplicate record already exists", 409);
  }
  if (maybeMongo?.name === "CastError") {
    return fail("Invalid resource identifier format", 400);
  }
  const message =
    err instanceof Error ? err.message : "An unexpected server error occurred";
  console.error("[CRM API Error]", err);
  return fail(message, 500);
}

export function normalizePhone(raw: string): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length > 10 && digits.startsWith("91")) {
    return digits.slice(-10);
  }
  if (digits.length > 10 && digits.startsWith("0")) {
    return digits.slice(-10);
  }
  return digits;
}
