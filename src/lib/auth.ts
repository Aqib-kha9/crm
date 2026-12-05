import { NextRequest } from "next/server";
import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { connectDB } from "@/lib/mongodb";
import { User, IUser } from "@/models/User";
import { EmployeeSession } from "@/models/EmployeeSession";

export const AUTH_COOKIE_NAME = "crm_auth_token";

export interface JwtPayload {
  sub: string;
  email: string;
  role: "admin" | "employee";
  name: string;
  sid?: string;
}

function getSecretKey(): Uint8Array {
  const secret =
    process.env.JWT_SECRET || "dev-only-insecure-crm-jwt-secret-change-in-prod";
  return new TextEncoder().encode(secret);
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(
  password: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function signAuthToken(
  payload: JwtPayload,
  expiresIn: string = "365d"
): Promise<string> {
  return new SignJWT({
    email: payload.email,
    role: payload.role,
    name: payload.name,
    ...(payload.sid ? { sid: payload.sid } : {}),
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(getSecretKey());
}

export async function verifyAuthToken(token: string): Promise<JwtPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    if (!payload.sub || !payload.role || !payload.email) {
      return null;
    }
    return {
      sub: payload.sub,
      email: String(payload.email),
      role: payload.role === "admin" ? "admin" : "employee",
      name: String(payload.name ?? ""),
      sid: payload.sid ? String(payload.sid) : undefined,
    };
  } catch {
    return null;
  }
}

export function extractTokenFromRequest(req: NextRequest): string | null {
  const authHeader = req.headers.get("authorization");
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }

  const cookieToken = req.cookies.get(AUTH_COOKIE_NAME)?.value;
  if (cookieToken) return cookieToken;

  return null;
}

export interface AuthenticatedContext {
  user: IUser;
  tokenPayload: JwtPayload;
}

/**
 * Authenticates incoming API requests from either Bearer JWT (Flutter mobile)
 * or HttpOnly cookie (Next.js web dashboard). Enforces active user status.
 */
export async function requireAuth(
  req: NextRequest
): Promise<AuthenticatedContext> {
  const token = extractTokenFromRequest(req);
  if (!token) {
    throw new AuthError("Authentication required", 401);
  }

  const payload = await verifyAuthToken(token);
  if (!payload) {
    throw new AuthError("Invalid or expired session token", 401);
  }

  await connectDB();
  const user = await User.findById(payload.sub).select("-passwordHash");
  if (!user) {
    throw new AuthError("User account not found", 401);
  }
  if (!user.isActive) {
    throw new AuthError(
      "Your account has been deactivated by the administrator",
      403
    );
  }

  // Enforce active server-side session when token is bound to an EmployeeSession (sid)
  if (payload.sid) {
    const session = await EmployeeSession.findById(payload.sid)
      .select("status logoutReason")
      .lean();
    if (!session || session.status !== "active") {
      const msg =
        session?.status === "force_logged_out"
          ? session.logoutReason ||
            "You were logged out by the administrator. Please request login again."
          : "Your login session has ended. Please sign in again.";
      throw new AuthError(msg, 401);
    }
    // Lightweight throttled heartbeat update (no await needed to keep requests fast)
    EmployeeSession.updateOne(
      { _id: payload.sid },
      { $set: { lastActiveAt: new Date() } }
    ).catch(() => {});
  }

  return { user, tokenPayload: payload };
}

export async function requireAdmin(
  req: NextRequest
): Promise<AuthenticatedContext> {
  const ctx = await requireAuth(req);
  if (ctx.user.role !== "admin") {
    throw new AuthError("Administrator access required", 403);
  }
  return ctx;
}

export class AuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.status = status;
  }
}
