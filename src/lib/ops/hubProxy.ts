import { NextRequest, NextResponse } from "next/server";
import { decryptSecret } from "../auth/crypto";
import { ensureDbInitialized } from "../db/init";
import { query } from "../db/pool";

export const ACTIVE_SERVER_COOKIE = "serverops_server_id";

export async function proxyToRemoteIfSelected(
  req: NextRequest
): Promise<NextResponse | null> {
  // Prevent proxy loops
  if (req.headers.get("x-serverops-hub") === "1") {
    return null;
  }

  const rawId =
    req.headers.get("x-server-id") ||
    req.cookies.get(ACTIVE_SERVER_COOKIE)?.value ||
    "local";

  if (!rawId || rawId === "local") {
    return null;
  }

  const serverId = Number(rawId);
  if (!Number.isInteger(serverId) || serverId <= 0) {
    return null;
  }

  await ensureDbInitialized();
  const res = await query<{
    id: number;
    name: string;
    base_url: string;
    token_encrypted: string;
    is_active: boolean;
  }>(
    `SELECT id, name, base_url, token_encrypted, is_active
     FROM servers
     WHERE id = $1
     LIMIT 1`,
    [serverId]
  );

  const server = res.rows[0];
  if (!server || !server.is_active) {
    return NextResponse.json(
      { error: `Selected remote server (#${serverId}) not found or inactive.` },
      { status: 404 }
    );
  }

  const token = decryptSecret(server.token_encrypted);
  const baseUrl = server.base_url.replace(/\/+$/, "");
  const targetUrl = `${baseUrl}${req.nextUrl.pathname}${req.nextUrl.search}`;

  try {
    const hasBody = req.method !== "GET" && req.method !== "HEAD";
    const bodyText = hasBody ? await req.text() : undefined;

    const upstream = await fetch(targetUrl, {
      method: req.method,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": req.headers.get("content-type") || "application/json",
        "x-serverops-hub": "1",
      },
      body: bodyText,
      signal: AbortSignal.timeout(20_000),
    });

    await query("UPDATE servers SET last_seen_at = NOW() WHERE id = $1", [
      server.id,
    ]).catch(() => {});

    const text = await upstream.text();
    return new NextResponse(text, {
      status: upstream.status,
      headers: {
        "Content-Type":
          upstream.headers.get("content-type") || "application/json",
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: `Failed to reach remote server "${server.name}" (${server.base_url}): ${
          err instanceof Error ? err.message : "Network error"
        }`,
      },
      { status: 502 }
    );
  }
}
