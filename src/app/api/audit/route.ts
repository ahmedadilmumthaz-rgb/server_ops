import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { query } from "@/lib/db/pool";
import { proxyToRemoteIfSelected } from "@/lib/ops/hubProxy";

export async function GET(req: NextRequest) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;
  const proxied = await proxyToRemoteIfSelected(req);
  if (proxied) return proxied;

  const category = req.nextUrl.searchParams.get("category");
  const limit = Math.min(
    Number(req.nextUrl.searchParams.get("limit") || "100"),
    250
  );

  const res = category
    ? await query(
        `SELECT id, user_email, category, action, target, details, status, error_message, ip_address, created_at
         FROM audit_logs
         WHERE category = $1
         ORDER BY created_at DESC
         LIMIT $2`,
        [category, limit]
      )
    : await query(
        `SELECT id, user_email, category, action, target, details, status, error_message, ip_address, created_at
         FROM audit_logs
         ORDER BY created_at DESC
         LIMIT $1`,
        [limit]
      );

  return NextResponse.json({ logs: res.rows });
}
