import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { ACTIVE_SERVER_COOKIE } from "@/lib/ops/hubProxy";

export async function POST(req: NextRequest) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const body = (await req.json().catch(() => ({}))) as { serverId?: string };
  const serverId = (body.serverId || "local").trim();

  const res = NextResponse.json({ ok: true, activeServerId: serverId });
  res.cookies.set(ACTIVE_SERVER_COOKIE, serverId, {
    httpOnly: false,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return res;
}
