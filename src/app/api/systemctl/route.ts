import fs from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { getClientIp, requireAuth } from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/audit";
import { isLinux, runCmd, runCmdOrThrow } from "@/lib/ops/runner";
import { assertSafeName } from "@/lib/ops/validators";
import { proxyToRemoteIfSelected } from "@/lib/ops/hubProxy";

const UNIT_DIR = process.env.SYSTEMD_UNIT_DIR || "/etc/systemd/system";

interface SystemdUnit {
  unit: string;
  load: string;
  active: string;
  sub: string;
  description: string;
  unitFileState?: string;
}

export async function GET(req: NextRequest) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;
  const proxied = await proxyToRemoteIfSelected(req);
  if (proxied) return proxied;

  const unitParam = req.nextUrl.searchParams.get("unit");

  if (!isLinux()) {
    return NextResponse.json({
      linux: false,
      message: "systemctl is only available on Linux hosts.",
      units: [],
    });
  }

  try {
    if (unitParam) {
      const unit = assertSafeName(unitParam, "systemd unit");
      const [statusRes, logsRes, catRes] = await Promise.all([
        runCmd("systemctl", ["status", unit, "--no-pager", "-l"]),
        runCmd("journalctl", ["-u", unit, "-n", "100", "--no-pager"]),
        runCmd("systemctl", ["cat", unit, "--no-pager"]),
      ]);

      return NextResponse.json({
        linux: true,
        unit,
        statusOutput: statusRes.stdout || statusRes.stderr,
        logsOutput: logsRes.stdout || logsRes.stderr,
        unitFileContent: catRes.stdout || "",
      });
    }

    const [unitsOut, filesOut] = await Promise.all([
      runCmd("systemctl", [
        "list-units",
        "--type=service",
        "--all",
        "--no-pager",
        "--plain",
        "--no-legend",
      ]),
      runCmd("systemctl", [
        "list-unit-files",
        "--type=service",
        "--no-pager",
        "--plain",
        "--no-legend",
      ]),
    ]);

    const fileStates = new Map<string, string>();
    for (const line of filesOut.stdout.split("\n")) {
      const parts = line.trim().split(/\s+/);
      if (parts[0] && parts[1]) {
        fileStates.set(parts[0], parts[1]);
      }
    }

    const units: SystemdUnit[] = [];
    for (const line of unitsOut.stdout.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const parts = trimmed.split(/\s+/);
      if (parts.length < 4) continue;
      const [unit, load, active, sub, ...descParts] = parts;
      units.push({
        unit,
        load,
        active,
        sub,
        description: descParts.join(" "),
        unitFileState: fileStates.get(unit) || "unknown",
      });
    }

    return NextResponse.json({ linux: true, units });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to inspect systemctl" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;
  const proxied = await proxyToRemoteIfSelected(req);
  if (proxied) return proxied;
  const ip = getClientIp(req);

  if (!isLinux()) {
    return NextResponse.json(
      { error: "systemctl operations require a Linux host." },
      { status: 400 }
    );
  }

  let body: {
    action?: string;
    unit?: string;
    content?: string;
  } = {};

  try {
    body = (await req.json()) as typeof body;
    const action = body.action || "";
    const rawUnit = body.unit || "";
    const unit = assertSafeName(
      rawUnit.endsWith(".service") ? rawUnit : `${rawUnit}.service`,
      "systemd unit"
    );

    const simpleActions = new Set([
      "start",
      "stop",
      "restart",
      "reload",
      "enable",
      "disable",
    ]);

    if (simpleActions.has(action)) {
      await runCmdOrThrow("systemctl", [action, unit], { sudo: true });
      await writeAuditLog({
        userId: auth.user.id,
        userEmail: auth.user.email,
        category: "systemctl",
        action,
        target: unit,
        status: "success",
        ipAddress: ip,
      });
      return NextResponse.json({ ok: true, unit, action });
    }

    if (action === "create" || action === "update") {
      const content = body.content || "";
      if (!content.trim()) {
        return NextResponse.json(
          { error: "Unit file content is required." },
          { status: 400 }
        );
      }
      const targetPath = path.join(/*turbopackIgnore: true*/ UNIT_DIR, unit);
      // Write via temp file + sudo cp/mv or direct fs if root
      const tmpPath = `/tmp/serverops-${Date.now()}-${unit}`;
      await fs.writeFile(tmpPath, content, "utf8");
      try {
        await runCmdOrThrow("mv", [tmpPath, targetPath], { sudo: true });
        await runCmdOrThrow("chmod", ["644", targetPath], { sudo: true });
        await runCmdOrThrow("systemctl", ["daemon-reload"], { sudo: true });
      } catch (err) {
        await fs.unlink(tmpPath).catch(() => {});
        throw err;
      }

      await writeAuditLog({
        userId: auth.user.id,
        userEmail: auth.user.email,
        category: "systemctl",
        action,
        target: unit,
        status: "success",
        ipAddress: ip,
      });
      return NextResponse.json({ ok: true, unit, action });
    }

    if (action === "delete") {
      const targetPath = path.join(/*turbopackIgnore: true*/ UNIT_DIR, unit);
      await runCmd("systemctl", ["stop", unit], { sudo: true });
      await runCmd("systemctl", ["disable", unit], { sudo: true });
      await runCmdOrThrow("rm", ["-f", targetPath], { sudo: true });
      await runCmdOrThrow("systemctl", ["daemon-reload"], { sudo: true });

      await writeAuditLog({
        userId: auth.user.id,
        userEmail: auth.user.email,
        category: "systemctl",
        action: "delete",
        target: unit,
        status: "success",
        ipAddress: ip,
      });
      return NextResponse.json({ ok: true, unit, action: "delete" });
    }

    return NextResponse.json(
      { error: `Unsupported action: ${action}` },
      { status: 400 }
    );
  } catch (err) {
    await writeAuditLog({
      userId: auth.user.id,
      userEmail: auth.user.email,
      category: "systemctl",
      action: body.action || "unknown",
      target: body.unit || null,
      status: "failure",
      errorMessage: err instanceof Error ? err.message : "Operation failed",
      ipAddress: ip,
    });
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Operation failed" },
      { status: 500 }
    );
  }
}
