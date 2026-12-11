import { NextRequest, NextResponse } from "next/server";
import { getClientIp, requireAuth } from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/audit";
import { isLinux, runCmd, runCmdOrThrow } from "@/lib/ops/runner";
import { assertSafeName } from "@/lib/ops/validators";
import { proxyToRemoteIfSelected } from "@/lib/ops/hubProxy";

function getPm2ExecOptions() {
  const pm2User = process.env.PM2_USER?.trim() || undefined;
  const pm2Bin = process.env.PM2_BIN?.trim() || "pm2";
  return {
    bin: pm2Bin,
    cmdOpts: pm2User ? { sudo: true, sudoUser: pm2User } : undefined,
  };
}

interface Pm2ProcessRaw {
  pm_id: number;
  name: string;
  pid: number;
  monit?: { memory?: number; cpu?: number };
  pm2_env?: {
    status?: string;
    restart_time?: number;
    pm_uptime?: number;
    exec_mode?: string;
    instances?: number;
    pm_exec_path?: string;
    pm_cwd?: string;
  };
}

export async function GET(req: NextRequest) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;
  const proxied = await proxyToRemoteIfSelected(req);
  if (proxied) return proxied;

  const logsTarget = req.nextUrl.searchParams.get("logs");

  if (!isLinux()) {
    return NextResponse.json({
      linux: false,
      message: "PM2 management is designed for Linux VPS hosts.",
      processes: [],
    });
  }

  try {
    const { bin: pm2Bin, cmdOpts } = getPm2ExecOptions();

    if (logsTarget) {
      const target = assertSafeName(logsTarget, "pm2 process");
      const logsRes = await runCmd(
        pm2Bin,
        ["logs", target, "--nostream", "--lines", "100"],
        cmdOpts
      );
      return NextResponse.json({
        linux: true,
        target,
        logs: logsRes.stdout || logsRes.stderr,
      });
    }

    const res = await runCmd(pm2Bin, ["jlist"], cmdOpts);
    if (res.code !== 0) {
      return NextResponse.json({
        linux: true,
        available: false,
        error: res.stderr || "PM2 not installed or daemon not running",
        processes: [],
      });
    }

    const parsed = JSON.parse(res.stdout || "[]") as Pm2ProcessRaw[];
    const processes = parsed.map((p) => ({
      pm_id: p.pm_id,
      name: p.name,
      pid: p.pid,
      status: p.pm2_env?.status || "unknown",
      cpu: p.monit?.cpu ?? 0,
      memoryMb: Math.round((p.monit?.memory ?? 0) / (1024 * 1024)),
      restarts: p.pm2_env?.restart_time ?? 0,
      uptimeMs: p.pm2_env?.pm_uptime ? Date.now() - p.pm2_env.pm_uptime : 0,
      mode: p.pm2_env?.exec_mode || "fork",
      instances: p.pm2_env?.instances ?? 1,
      script: p.pm2_env?.pm_exec_path || "",
      cwd: p.pm2_env?.pm_cwd || "",
    }));

    return NextResponse.json({ linux: true, available: true, processes });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to query PM2" },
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
      { error: "PM2 operations require a Linux host." },
      { status: 400 }
    );
  }

  let body: {
    action?: string;
    target?: string;
    script?: string;
    name?: string;
    cwd?: string;
    instances?: number;
  } = {};

  try {
    body = (await req.json()) as typeof body;
    const action = body.action || "";
    const { bin: pm2Bin, cmdOpts } = getPm2ExecOptions();

    if (action === "save") {
      await runCmdOrThrow(pm2Bin, ["save"], cmdOpts);
      await writeAuditLog({
        userId: auth.user.id,
        userEmail: auth.user.email,
        category: "pm2",
        action: "save",
        status: "success",
        ipAddress: ip,
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "create") {
      const script = (body.script || "").trim();
      const name = assertSafeName(body.name || "", "pm2 process name");
      if (!script) {
        return NextResponse.json(
          { error: "Script or executable path is required." },
          { status: 400 }
        );
      }
      const args = ["start", script, "--name", name];
      if (body.cwd?.trim()) {
        args.push("--cwd", body.cwd.trim());
      }
      if (body.instances && body.instances > 1) {
        args.push("-i", String(Math.min(body.instances, 16)));
      }
      await runCmdOrThrow(pm2Bin, args, cmdOpts);
      await writeAuditLog({
        userId: auth.user.id,
        userEmail: auth.user.email,
        category: "pm2",
        action: "create",
        target: name,
        details: { script, cwd: body.cwd, instances: body.instances },
        status: "success",
        ipAddress: ip,
      });
      return NextResponse.json({ ok: true, name });
    }

    const target = assertSafeName(body.target || "", "pm2 process");
    if (!["start", "stop", "restart", "reload", "delete"].includes(action)) {
      return NextResponse.json(
        { error: `Unsupported action: ${action}` },
        { status: 400 }
      );
    }

    await runCmdOrThrow(pm2Bin, [action, target], cmdOpts);
    await writeAuditLog({
      userId: auth.user.id,
      userEmail: auth.user.email,
      category: "pm2",
      action,
      target,
      status: "success",
      ipAddress: ip,
    });
    return NextResponse.json({ ok: true, target, action });
  } catch (err) {
    await writeAuditLog({
      userId: auth.user.id,
      userEmail: auth.user.email,
      category: "pm2",
      action: body.action || "unknown",
      target: body.target || body.name || null,
      status: "failure",
      errorMessage: err instanceof Error ? err.message : "PM2 error",
      ipAddress: ip,
    });
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "PM2 operation failed" },
      { status: 500 }
    );
  }
}
