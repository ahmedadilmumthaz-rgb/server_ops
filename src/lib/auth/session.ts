import { SignJWT, jwtVerify } from "jose";
import { cookies, headers } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqualStr } from "./crypto";
import { ensureDbInitialized } from "../db/init";
import { query } from "../db/pool";

export const SESSION_COOKIE_NAME = "serverops_session";
const SESSION_TTL_HOURS = 12;

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  role: "admin" | "operator";
  jti: string;
}

function getSecretKey(): Uint8Array {
  const secret = process.env.AUTH_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("AUTH_SECRET environment variable must be set in production.");
    }
    return new TextEncoder().encode("dev-only-insecure-serverops-secret-change-me");
  }
  return new TextEncoder().encode(secret);
}

export async function signSessionToken(payload: {
  userId: number;
  email: string;
  role: "admin" | "operator";
  jti: string;
}): Promise<{ token: string; expiresAt: Date }> {
  const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 60 * 60 * 1000);
  const token = await new SignJWT({
    sub: String(payload.userId),
    email: payload.email,
    role: payload.role,
    jti: payload.jti,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(expiresAt)
    .sign(getSecretKey());

  return { token, expiresAt };
}

export async function verifySessionJwt(token: string): Promise<{
  userId: number;
  email: string;
  role: "admin" | "operator";
  jti: string;
} | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    if (!payload.sub || !payload.jti || !payload.email || !payload.role) {
      return null;
    }
    return {
      userId: Number(payload.sub),
      email: String(payload.email),
      role: payload.role === "admin" ? "admin" : "operator",
      jti: String(payload.jti),
    };
  } catch {
    return null;
  }
}

export function isValidAgentBearer(authHeader: string | null): boolean {
  const agentToken = process.env.NODE_AGENT_TOKEN;
  if (!agentToken || !authHeader) return false;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  return timingSafeEqualStr(match[1].trim(), agentToken);
}

export async function getSessionUser(): Promise<AuthUser | null> {
  const hdrs = await headers();
  if (isValidAgentBearer(hdrs.get("authorization"))) {
    return {
      id: 0,
      email: "hub-agent@serverops.internal",
      name: "Hub Agent",
      role: "admin",
      jti: "agent",
    };
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  const claims = await verifySessionJwt(token);
  if (!claims) return null;

  await ensureDbInitialized();

  const res = await query<{
    id: number;
    email: string;
    name: string;
    role: "admin" | "operator";
    is_active: boolean;
  }>(
    `SELECT u.id, u.email, u.name, u.role, u.is_active
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.jti = $1
       AND s.revoked_at IS NULL
       AND s.expires_at > NOW()
       AND u.is_active = TRUE
     LIMIT 1`,
    [claims.jti]
  );

  const row = res.rows[0];
  if (!row) return null;

  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    jti: claims.jti,
  };
}

export async function requireAuth(): Promise<
  { user: AuthUser; errorResponse?: never } | { user?: never; errorResponse: NextResponse }
> {
  const user = await getSessionUser();
  if (!user) {
    return {
      errorResponse: NextResponse.json(
        { error: "Unauthorized. Please sign in with 2FA." },
        { status: 401 }
      ),
    };
  }
  return { user };
}

export async function requireAdmin(): Promise<
  { user: AuthUser; errorResponse?: never } | { user?: never; errorResponse: NextResponse }
> {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth;
  if (auth.user.role !== "admin") {
    return {
      errorResponse: NextResponse.json(
        { error: "Forbidden. Admin role required." },
        { status: 403 }
      ),
    };
  }
  return auth;
}

export function getClientIp(req: NextRequest): string | null {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]?.trim() || null;
  return req.headers.get("x-real-ip") || null;
}

export function setSessionCookie(
  res: NextResponse,
  token: string,
  expiresAt: Date
): void {
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}
