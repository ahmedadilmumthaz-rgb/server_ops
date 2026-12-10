import { NextRequest, NextResponse } from "next/server";
import { ensureDbInitialized } from "@/lib/db/init";
import { query } from "@/lib/db/pool";
import { generateOtpCode, generateToken, sha256 } from "@/lib/auth/crypto";
import { sendOtpEmail } from "@/lib/auth/mailgun";
import { getClientIp } from "@/lib/auth/session";

export async function POST(req: NextRequest) {
  await ensureDbInitialized();
  const ip = getClientIp(req);

  try {
    const body = (await req.json()) as { challengeToken?: string };
    const challengeToken = (body.challengeToken || "").trim();
    if (!challengeToken) {
      return NextResponse.json(
        { error: "Challenge token is required." },
        { status: 400 }
      );
    }

    const existing = await query<{
      otp_id: number;
      user_id: number;
      created_at: Date;
      consumed_at: Date | null;
      email: string;
      name: string;
      is_active: boolean;
    }>(
      `SELECT o.id AS otp_id, o.user_id, o.created_at, o.consumed_at,
              u.email, u.name, u.is_active
       FROM otp_codes o
       JOIN users u ON u.id = o.user_id
       WHERE o.challenge_token = $1
       LIMIT 1`,
      [challengeToken]
    );

    const record = existing.rows[0];
    if (!record || !record.is_active || record.consumed_at) {
      return NextResponse.json(
        { error: "Invalid verification session." },
        { status: 400 }
      );
    }

    const secondsSince =
      (Date.now() - new Date(record.created_at).getTime()) / 1000;
    if (secondsSince < 30) {
      return NextResponse.json(
        {
          error: `Please wait ${Math.ceil(30 - secondsSince)}s before requesting a new code.`,
        },
        { status: 429 }
      );
    }

    await query("UPDATE otp_codes SET consumed_at = NOW() WHERE id = $1", [
      record.otp_id,
    ]);

    const code = generateOtpCode();
    const newChallengeToken = generateToken(24);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await query(
      `INSERT INTO otp_codes (user_id, challenge_token, code_hash, expires_at, ip_address)
       VALUES ($1, $2, $3, $4, $5)`,
      [record.user_id, newChallengeToken, sha256(code), expiresAt, ip]
    );

    const mailResult = await sendOtpEmail({
      to: record.email,
      name: record.name,
      code,
      ipAddress: ip,
    });

    return NextResponse.json({
      challengeToken: newChallengeToken,
      deliveredVia: mailResult.deliveredVia,
      expiresAt: expiresAt.toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to resend OTP." },
      { status: 500 }
    );
  }
}
