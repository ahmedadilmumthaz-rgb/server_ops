import { NextRequest, NextResponse } from "next/server";
import {
  clearSessionCookie,
  getClientIp,
  getSessionUser,
} from "@/lib/auth/session";
import { query } from "@/lib/db/pool";
import { writeAuditLog } from "@/lib/audit";

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (user) {
    await query(
      "UPDATE sessions SET revoked_at = NOW() WHERE jti = $1",
      [user.jti]
    );
    await writeAuditLog({
      userId: user.id,
      userEmail: user.email,
      category: "auth",
      action: "logout",
      status: "success",
      ipAddress: getClientIp(req),
    });
  }

  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res);
  return res;
}
