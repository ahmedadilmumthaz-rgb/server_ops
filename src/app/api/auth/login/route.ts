import { NextRequest, NextResponse } from "next/server";
import { ensureDbInitialized } from "@/lib/db/init";
import { query } from "@/lib/db/pool";
import {
  generateOtpCode,
  generateToken,
  sha256,
  verifyPassword,
} from "@/lib/auth/crypto";
import { sendOtpEmail } from "@/lib/auth/mailgun";
import { getClientIp } from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/audit";

export async function POST(req: NextRequest) {
  await ensureDbInitialized();
  const ip = getClientIp(req);

  try {
    const body = (await req.json()) as { email?: string; password?: string };
    const email = (body.email || "").trim().toLowerCase();
    const password = body.password || "";

    if (!email || !password) {
      return NextResponse.json(
        { error: "Email and password are required." },
        { status: 400 }
      );
    }

    const userRes = await query<{
      id: number;
      email: string;
      name: string;
      password_hash: string;
      role: "admin" | "operator";
      is_active: boolean;
    }>(
      `SELECT id, email, name, password_hash, role, is_active
       FROM users
       WHERE email = $1
       LIMIT 1`,
      [email]
    );

    const user = userRes.rows[0];
    if (!user || !user.is_active || !verifyPassword(password, user.password_hash)) {
      await writeAuditLog({
        userEmail: email,
        category: "auth",
        action: "login_password_failed",
        status: "failure",
        errorMessage: "Invalid credentials or inactive account",
        ipAddress: ip,
      });
      return NextResponse.json(
        { error: "Invalid email or password." },
        { status: 401 }
      );
    }

    const code = generateOtpCode();
    const challengeToken = generateToken(24);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await query(
      `INSERT INTO otp_codes (user_id, challenge_token, code_hash, expires_at, ip_address)
       VALUES ($1, $2, $3, $4, $5)`,
      [user.id, challengeToken, sha256(code), expiresAt, ip]
    );

    const mailResult = await sendOtpEmail({
      to: user.email,
      name: user.name,
      code,
      ipAddress: ip,
    });

    await writeAuditLog({
      userId: user.id,
      userEmail: user.email,
      category: "auth",
      action: "otp_dispatched",
      details: { deliveredVia: mailResult.deliveredVia },
      status: "success",
      ipAddress: ip,
    });

    return NextResponse.json({
      challengeToken,
      email: user.email,
      deliveredVia: mailResult.deliveredVia,
      expiresAt: expiresAt.toISOString(),
    });
  } catch (err) {
    console.error("[ServerOps] Login error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Authentication failed." },
      { status: 500 }
    );
  }
}
