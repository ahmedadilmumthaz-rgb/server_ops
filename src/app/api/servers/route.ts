import os from "node:os";
import { NextRequest, NextResponse } from "next/server";
import si from "systeminformation";
import { decryptSecret, encryptSecret } from "@/lib/auth/crypto";
import { getClientIp, requireAdmin, requireAuth } from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/audit";
import { ensureDbInitialized } from "@/lib/db/init";
import { query } from "@/lib/db/pool";
import { ACTIVE_SERVER_COOKIE } from "@/lib/ops/hubProxy";

interface ServerRow {
  id: number;
  name: string;
  base_url: string;
  token_encrypted: string;
  notes: string | null;
  is_active: boolean;
  last_seen_at: Date | null;
  created_at: Date;
}

interface FleetSummary {
  id: string;
  name: string;
  baseUrl: string;
  isLocal: boolean;
  isActive: boolean;
  notes: string | null;
  lastSeenAt: string | null;
  online: boolean;
  error?: string;
  hostname?: string;
  os?: string;
  uptimeSeconds?: number;
  cpuPercent?: number;
  memUsedPercent?: number;
  memTotalGb?: number;
  diskUsedPercent?: number;
}

async function getLocalSummary(): Promise<FleetSummary> {
  try {
    const [cpuLoad, mem, fsSize, osInfo] = await Promise.all([
      si.currentLoad(),
      si.mem(),
      si.fsSize(),
      si.osInfo(),
    ]);
    const totalMemMb = Math.round(mem.total / (1024 * 1024));
    const usedMemMb = Math.round(mem.active / (1024 * 1024));
    return {
      id: "local",
      name: `Local Hub (${osInfo.hostname || os.hostname()})`,
      baseUrl: "local",
      isLocal: true,
      isActive: true,
      notes: "Primary ServerOps Hub",
      lastSeenAt: new Date().toISOString(),
      online: true,
      hostname: osInfo.hostname || os.hostname(),
      os: `${osInfo.distro} ${osInfo.release}`.trim(),
      uptimeSeconds: os.uptime(),
      cpuPercent: Number(cpuLoad.currentLoad.toFixed(1)),
      memUsedPercent:
        totalMemMb > 0 ? Number(((usedMemMb / totalMemMb) * 100).toFixed(1)) : 0,
      memTotalGb: Number((totalMemMb / 1024).toFixed(1)),
      diskUsedPercent: Number((fsSize[0]?.use || 0).toFixed(1)),
    };
  } catch (err) {
    return {
      id: "local",
      name: `Local Hub (${os.hostname()})`,
      baseUrl: "local",
      isLocal: true,
      isActive: true,
      notes: "Primary ServerOps Hub",
      lastSeenAt: null,
      online: false,
      error: err instanceof Error ? err.message : "Failed to read local metrics",
    };
  }
}

async function fetchRemoteSummary(row: ServerRow): Promise<FleetSummary> {
  const base: FleetSummary = {
    id: String(row.id),
    name: row.name,
    baseUrl: row.base_url,
    isLocal: false,
    isActive: row.is_active,
    notes: row.notes,
    lastSeenAt: row.last_seen_at ? new Date(row.last_seen_at).toISOString() : null,
    online: false,
  };

  if (!row.is_active) {
    return { ...base, error: "Disabled" };
  }

  try {
    const token = decryptSecret(row.token_encrypted);
    const url = `${row.base_url.replace(/\/+$/, "")}/api/system/metrics`;
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        "x-serverops-hub": "1",
      },
      signal: AbortSignal.timeout(4_500),
    });

    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      return {
        ...base,
        error: errData.error || `HTTP ${res.status}`,
      };
    }

    const m = (await res.json()) as {
      hostname?: string;
      os?: string;
      uptimeSeconds?: number;
      cpu?: { usagePercent?: number };
      memory?: { usedPercent?: number; totalMb?: number };
      disks?: Array<{ usePercent?: number }>;
    };

    await query("UPDATE servers SET last_seen_at = NOW() WHERE id = $1", [
      row.id,
    ]).catch(() => {});

    return {
      ...base,
      online: true,
      lastSeenAt: new Date().toISOString(),
      hostname: m.hostname,
      os: m.os,
      uptimeSeconds: m.uptimeSeconds,
      cpuPercent: m.cpu?.usagePercent,
      memUsedPercent: m.memory?.usedPercent,
      memTotalGb: m.memory?.totalMb
        ? Number((m.memory.totalMb / 1024).toFixed(1))
        : undefined,
      diskUsedPercent: m.disks?.[0]?.usePercent,
    };
  } catch (err) {
    return {
      ...base,
      error: err instanceof Error ? err.message : "Unreachable",
    };
  }
}

export async function GET(req: NextRequest) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;
  await ensureDbInitialized();

  const includeMetrics = req.nextUrl.searchParams.get("metrics") === "true";
  const activeServerId =
    req.cookies.get(ACTIVE_SERVER_COOKIE)?.value || "local";

  const rowsRes = await query<ServerRow>(
    `SELECT id, name, base_url, token_encrypted, notes, is_active, last_seen_at, created_at
     FROM servers
     ORDER BY id ASC`
  );

  if (!includeMetrics) {
    const servers = [
      {
        id: "local",
        name: `Local Hub (${os.hostname()})`,
        baseUrl: "local",
        isLocal: true,
        isActive: true,
        notes: "Primary ServerOps Hub",
        lastSeenAt: null,
      },
      ...rowsRes.rows.map((r) => ({
        id: String(r.id),
        name: r.name,
        baseUrl: r.base_url,
        isLocal: false,
        isActive: r.is_active,
        notes: r.notes,
        lastSeenAt: r.last_seen_at
          ? new Date(r.last_seen_at).toISOString()
          : null,
      })),
    ];
    return NextResponse.json({ activeServerId, servers });
  }

  const [localSummary, ...remoteSummaries] = await Promise.all([
    getLocalSummary(),
    ...rowsRes.rows.map((r) => fetchRemoteSummary(r)),
  ]);

  return NextResponse.json({
    activeServerId,
    servers: [localSummary, ...remoteSummaries],
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;
  await ensureDbInitialized();
  const ip = getClientIp(req);

  try {
    const body = (await req.json()) as {
      name?: string;
      baseUrl?: string;
      token?: string;
      notes?: string;
    };
    const name = (body.name || "").trim();
    const baseUrl = (body.baseUrl || "").trim().replace(/\/+$/, "");
    const token = (body.token || "").trim();
    const notes = (body.notes || "").trim() || null;

    if (!name || !baseUrl || !token) {
      return NextResponse.json(
        { error: "Name, Base URL, and Node Agent Token are required." },
        { status: 400 }
      );
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(baseUrl);
      if (!["http:", "https:"].includes(parsedUrl.protocol)) {
        throw new Error("URL must start with http:// or https://");
      }
    } catch {
      return NextResponse.json(
        { error: "Invalid Base URL. Use http:// or https://." },
        { status: 400 }
      );
    }

    const encrypted = encryptSecret(token);
    const created = await query<{ id: number }>(
      `INSERT INTO servers (name, base_url, token_encrypted, notes)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [name, parsedUrl.origin + parsedUrl.pathname.replace(/\/+$/, ""), encrypted, notes]
    );

    await writeAuditLog({
      userId: auth.user.id,
      userEmail: auth.user.email,
      category: "system",
      action: "add_server",
      target: name,
      details: { baseUrl },
      status: "success",
      ipAddress: ip,
    });

    return NextResponse.json({ ok: true, id: created.rows[0]?.id });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to add server" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;
  await ensureDbInitialized();
  const ip = getClientIp(req);

  try {
    const body = (await req.json()) as {
      id?: number | string;
      name?: string;
      baseUrl?: string;
      token?: string;
      notes?: string;
      is_active?: boolean;
    };
    const id = Number(body.id);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json(
        { error: "Valid server id is required." },
        { status: 400 }
      );
    }

    const updates: string[] = ["updated_at = NOW()"];
    const params: unknown[] = [];
    let idx = 1;

    if (body.name !== undefined) {
      updates.push(`name = $${idx++}`);
      params.push(body.name.trim());
    }
    if (body.baseUrl !== undefined) {
      updates.push(`base_url = $${idx++}`);
      params.push(body.baseUrl.trim().replace(/\/+$/, ""));
    }
    if (body.token !== undefined && body.token.trim()) {
      updates.push(`token_encrypted = $${idx++}`);
      params.push(encryptSecret(body.token.trim()));
    }
    if (body.notes !== undefined) {
      updates.push(`notes = $${idx++}`);
      params.push(body.notes.trim() || null);
    }
    if (body.is_active !== undefined) {
      updates.push(`is_active = $${idx++}`);
      params.push(Boolean(body.is_active));
    }

    params.push(id);
    await query(
      `UPDATE servers SET ${updates.join(", ")} WHERE id = $${idx}`,
      params
    );

    await writeAuditLog({
      userId: auth.user.id,
      userEmail: auth.user.email,
      category: "system",
      action: "update_server",
      target: String(id),
      status: "success",
      ipAddress: ip,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update server" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;
  await ensureDbInitialized();
  const ip = getClientIp(req);

  const id = Number(req.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json(
      { error: "Valid server id is required." },
      { status: 400 }
    );
  }

  await query("DELETE FROM servers WHERE id = $1", [id]);
  await writeAuditLog({
    userId: auth.user.id,
    userEmail: auth.user.email,
    category: "system",
    action: "delete_server",
    target: String(id),
    status: "success",
    ipAddress: ip,
  });

  return NextResponse.json({ ok: true });
}
