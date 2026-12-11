import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { encryptSecret, verifyPassword } from "@/lib/auth/crypto";
import { getClientIp, requireAuth } from "@/lib/auth/session";
import {
  buildOtpauthUri,
  generateTotpSecret,
  verifyTotpCode,
} from "@/lib/auth/totp";
import { writeAuditLog } from "@/lib/audit";
import { query } from "@/lib/db/pool";

export async function GET() {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;
  if (auth.user.id === 0) {
    return NextResponse.json({ totpEnabled: false });
  }

  const res = await query<{ totp_enabled: boolean }>(
    "SELECT totp_enabled FROM users WHERE id = $1 LIMIT 1",
    [auth.user.id]
  );

  return NextResponse.json({
    totpEnabled: Boolean(res.rows[0]?.totp_enabled),
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;
  const ip = getClientIp(req);

  try {
    const body = (await req.json()) as {
      action?: "setup" | "confirm";
      secret?: string;
      code?: string;
    };

    if (body.action === "setup") {
      const secret = generateTotpSecret();
      const otpauthUri = buildOtpauthUri({
        email: auth.user.email,
        secret,
      });
      const qrDataUrl = await QRCode.toDataURL(otpauthUri, {
        width: 220,
        margin: 1,
      });
      return NextResponse.json({ secret, otpauthUri, qrDataUrl });
    }

    if (body.action === "confirm") {
      const secret = (body.secret || "").trim();
      const code = (body.code || "").trim();
      if (!secret || !verifyTotpCode(secret, code)) {
        return NextResponse.json(
          { error: "Invalid 6-digit authenticator code. Please try again." },
          { status: 400 }
        );
      }

      const encrypted = encryptSecret(secret);
      await query(
        `UPDATE users
         SET totp_secret_encrypted = $1, totp_enabled = TRUE, updated_at = NOW()
         WHERE id = $2`,
        [encrypted, auth.user.id]
      );

      await writeAuditLog({
        userId: auth.user.id,
        userEmail: auth.user.email,
        category: "auth",
        action: "totp_enabled",
        status: "success",
        ipAddress: ip,
      });

      return NextResponse.json({ ok: true, totpEnabled: true });
    }

    return NextResponse.json({ error: "Invalid action." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "TOTP setup failed" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;
  const ip = getClientIp(req);

  try {
    const body = (await req.json()) as { password?: string };
    const password = body.password || "";
    if (!password) {
      return NextResponse.json(
        { error: "Current password is required to disable Authenticator 2FA." },
        { status: 400 }
      );
    }

    const res = await query<{ password_hash: string }>(
      "SELECT password_hash FROM users WHERE id = $1 LIMIT 1",
      [auth.user.id]
    );
    const row = res.rows[0];
    if (!row || !verifyPassword(password, row.password_hash)) {
      return NextResponse.json(
        { error: "Incorrect password." },
        { status: 401 }
      );
    }

    await query(
      `UPDATE users
       SET totp_secret_encrypted = NULL, totp_enabled = FALSE, updated_at = NOW()
       WHERE id = $1`,
      [auth.user.id]
    );

    await writeAuditLog({
      userId: auth.user.id,
      userEmail: auth.user.email,
      category: "auth",
      action: "totp_disabled",
      status: "success",
      ipAddress: ip,
    });

    return NextResponse.json({ ok: true, totpEnabled: false });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to disable TOTP" },
      { status: 500 }
    );
  }
}
