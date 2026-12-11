import { NextRequest, NextResponse } from "next/server";
import { ensureDbInitialized } from "@/lib/db/init";
import { query } from "@/lib/db/pool";
import { decryptSecret, generateToken, sha256 } from "@/lib/auth/crypto";
import {
  getClientIp,
  setSessionCookie,
  signSessionToken,
} from "@/lib/auth/session";
import { verifyTotpCode } from "@/lib/auth/totp";
import { writeAuditLog } from "@/lib/audit";

const MAX_OTP_ATTEMPTS = 5;

export async function POST(req: NextRequest) {
  await ensureDbInitialized();
  const ip = getClientIp(req);

  try {
    const body = (await req.json()) as {
      challengeToken?: string;
      code?: string;
    };
    const challengeToken = (body.challengeToken || "").trim();
    const code = (body.code || "").trim();

    if (!challengeToken || !/^\d{6}$/.test(code)) {
      return NextResponse.json(
        { error: "Valid challenge token and 6-digit code are required." },
        { status: 400 }
      );
    }

    const otpRes = await query<{
      otp_id: number;
      user_id: number;
      code_hash: string;
      method: string;
      attempts: number;
      expires_at: Date;
      consumed_at: Date | null;
      email: string;
      name: string;
      role: "admin" | "operator";
      is_active: boolean;
      totp_enabled: boolean;
      totp_secret_encrypted: string | null;
    }>(
      `SELECT o.id AS otp_id, o.user_id, o.code_hash, COALESCE(o.method, 'email') AS method,
              o.attempts, o.expires_at, o.consumed_at,
              u.email, u.name, u.role, u.is_active, u.totp_enabled, u.totp_secret_encrypted
       FROM otp_codes o
       JOIN users u ON u.id = o.user_id
       WHERE o.challenge_token = $1
       LIMIT 1`,
      [challengeToken]
    );

    const record = otpRes.rows[0];
    if (!record || !record.is_active) {
      return NextResponse.json(
        { error: "Invalid or expired verification challenge." },
        { status: 401 }
      );
    }

    if (record.consumed_at) {
      return NextResponse.json(
        { error: "This verification code has already been used." },
        { status: 401 }
      );
    }

    if (new Date(record.expires_at).getTime() < Date.now()) {
      return NextResponse.json(
        { error: "Verification challenge has expired. Please sign in again." },
        { status: 401 }
      );
    }

    if (record.attempts >= MAX_OTP_ATTEMPTS) {
      return NextResponse.json(
        { error: "Too many failed attempts. Please sign in again." },
        { status: 429 }
      );
    }

    let valid = false;
    if (record.method === "totp") {
      if (record.totp_enabled && record.totp_secret_encrypted) {
        const secret = decryptSecret(record.totp_secret_encrypted);
        valid = verifyTotpCode(secret, code);
      }
    } else {
      valid = sha256(code) === record.code_hash;
    }

    if (!valid) {
      await query(
        "UPDATE otp_codes SET attempts = attempts + 1 WHERE id = $1",
        [record.otp_id]
      );
      await writeAuditLog({
        userId: record.user_id,
        userEmail: record.email,
        category: "auth",
        action:
          record.method === "totp"
            ? "totp_verify_failed"
            : "otp_verify_failed",
        status: "failure",
        errorMessage: "Incorrect verification code",
        ipAddress: ip,
      });
      return NextResponse.json(
        {
          error: `Incorrect verification code (${MAX_OTP_ATTEMPTS - record.attempts - 1} attempts remaining).`,
        },
        { status: 401 }
      );
    }

    await query(
      "UPDATE otp_codes SET consumed_at = NOW() WHERE id = $1",
      [record.otp_id]
    );

    const jti = generateToken(24);
    const { token, expiresAt } = await signSessionToken({
      userId: record.user_id,
      email: record.email,
      role: record.role,
      jti,
    });

    await query(
      `INSERT INTO sessions (user_id, jti, ip_address, user_agent, expires_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        record.user_id,
        jti,
        ip,
        req.headers.get("user-agent") || null,
        expiresAt,
      ]
    );

    await query("UPDATE users SET last_login_at = NOW() WHERE id = $1", [
      record.user_id,
    ]);

    await writeAuditLog({
      userId: record.user_id,
      userEmail: record.email,
      category: "auth",
      action: "login_success",
      details: { method: record.method },
      status: "success",
      ipAddress: ip,
    });

    const res = NextResponse.json({
      user: {
        id: record.user_id,
        email: record.email,
        name: record.name,
        role: record.role,
      },
    });
    setSessionCookie(res, token, expiresAt);
    return res;
  } catch (err) {
    console.error("[ServerOps] OTP verify error:", err);
    return NextResponse.json(
      { error: "Failed to verify 2FA code." },
      { status: 500 }
    );
  }
}
