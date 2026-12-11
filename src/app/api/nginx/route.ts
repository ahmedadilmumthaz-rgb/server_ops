import fs from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { getClientIp, requireAuth } from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/audit";
import { isLinux, runCmd, runCmdOrThrow } from "@/lib/ops/runner";
import { assertSafeName } from "@/lib/ops/validators";
import { proxyToRemoteIfSelected } from "@/lib/ops/hubProxy";

const SITES_AVAILABLE =
  process.env.NGINX_SITES_AVAILABLE || "/etc/nginx/sites-available";
const SITES_ENABLED =
  process.env.NGINX_SITES_ENABLED || "/etc/nginx/sites-enabled";

export async function GET(req: NextRequest) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;
  const proxied = await proxyToRemoteIfSelected(req);
  if (proxied) return proxied;

  if (!isLinux()) {
    return NextResponse.json({
      linux: false,
      message: "Nginx management is only available on Linux hosts.",
      sites: [],
    });
  }

  const siteParam = req.nextUrl.searchParams.get("site");
  const wantLogs = req.nextUrl.searchParams.get("logs") === "true";

  try {
    if (siteParam) {
      const site = assertSafeName(siteParam, "nginx site");
      const filePath = path.join(/*turbopackIgnore: true*/ SITES_AVAILABLE, site);
      const content = await fs.readFile(filePath, "utf8");
      return NextResponse.json({ linux: true, site, content });
    }

    if (wantLogs) {
      const [errLog, accLog] = await Promise.all([
        runCmd("tail", ["-n", "100", "/var/log/nginx/error.log"], { sudo: true }),
        runCmd("tail", ["-n", "100", "/var/log/nginx/access.log"], { sudo: true }),
      ]);
      return NextResponse.json({
        linux: true,
        errorLog: errLog.stdout || errLog.stderr,
        accessLog: accLog.stdout || accLog.stderr,
      });
    }

    const [activeRes, versionRes, testRes] = await Promise.all([
      runCmd("systemctl", ["is-active", "nginx"]),
      runCmd("nginx", ["-v"]),
      runCmd("nginx", ["-t"], { sudo: true }),
    ]);

    const availableFiles = await fs
      .readdir(/*turbopackIgnore: true*/ SITES_AVAILABLE)
      .catch(() => []);
    const enabledFiles = new Set(
      await fs
        .readdir(/*turbopackIgnore: true*/ SITES_ENABLED)
        .catch(() => [])
    );

    const sites = availableFiles.map((name) => ({
      name,
      enabled: enabledFiles.has(name),
    }));

    return NextResponse.json({
      linux: true,
      active: activeRes.stdout.trim() === "active",
      statusText: activeRes.stdout.trim() || activeRes.stderr.trim(),
      version: (versionRes.stderr || versionRes.stdout).trim(),
      configTestOk: testRes.code === 0,
      configTestOutput: (testRes.stderr || testRes.stdout).trim(),
      sites,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to inspect nginx" },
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
      { error: "Nginx operations require a Linux host." },
      { status: 400 }
    );
  }

  let body: { action?: string; site?: string; content?: string } = {};

  try {
    body = (await req.json()) as typeof body;
    const action = body.action || "";

    if (action === "test") {
      const testRes = await runCmd("nginx", ["-t"], { sudo: true });
      return NextResponse.json({
        ok: testRes.code === 0,
        output: (testRes.stderr || testRes.stdout).trim(),
      });
    }

    if (action === "reload" || action === "restart") {
      await runCmdOrThrow("nginx", ["-t"], { sudo: true });
      await runCmdOrThrow("systemctl", [action, "nginx"], { sudo: true });
      await writeAuditLog({
        userId: auth.user.id,
        userEmail: auth.user.email,
        category: "nginx",
        action,
        target: "nginx.service",
        status: "success",
        ipAddress: ip,
      });
      return NextResponse.json({ ok: true, action });
    }

    const site = assertSafeName(body.site || "", "nginx site");
    const availPath = path.join(/*turbopackIgnore: true*/ SITES_AVAILABLE, site);
    const enabledPath = path.join(/*turbopackIgnore: true*/ SITES_ENABLED, site);

    if (action === "save") {
      const content = body.content ?? "";
      if (!content.trim()) {
        return NextResponse.json(
          { error: "Config content cannot be empty." },
          { status: 400 }
        );
      }
      const tmpPath = `/tmp/serverops-nginx-${Date.now()}-${site}`;
      await fs.writeFile(tmpPath, content, "utf8");
      try {
        await runCmdOrThrow("mv", [tmpPath, availPath], { sudo: true });
        await runCmdOrThrow("chmod", ["644", availPath], { sudo: true });
      } catch (err) {
        await fs.unlink(tmpPath).catch(() => {});
        throw err;
      }

      const testRes = await runCmd("nginx", ["-t"], { sudo: true });
      await writeAuditLog({
        userId: auth.user.id,
        userEmail: auth.user.email,
        category: "nginx",
        action: "save_site",
        target: site,
        details: { configTestOk: testRes.code === 0 },
        status: "success",
        ipAddress: ip,
      });

      return NextResponse.json({
        ok: true,
        site,
        configTestOk: testRes.code === 0,
        configTestOutput: (testRes.stderr || testRes.stdout).trim(),
      });
    }

    if (action === "enable") {
      await runCmdOrThrow("ln", ["-sf", availPath, enabledPath], { sudo: true });
      await runCmdOrThrow("nginx", ["-t"], { sudo: true });
      await runCmdOrThrow("systemctl", ["reload", "nginx"], { sudo: true });
      await writeAuditLog({
        userId: auth.user.id,
        userEmail: auth.user.email,
        category: "nginx",
        action: "enable_site",
        target: site,
        status: "success",
        ipAddress: ip,
      });
      return NextResponse.json({ ok: true, site, action });
    }

    if (action === "disable") {
      await runCmdOrThrow("rm", ["-f", enabledPath], { sudo: true });
      await runCmdOrThrow("systemctl", ["reload", "nginx"], { sudo: true });
      await writeAuditLog({
        userId: auth.user.id,
        userEmail: auth.user.email,
        category: "nginx",
        action: "disable_site",
        target: site,
        status: "success",
        ipAddress: ip,
      });
      return NextResponse.json({ ok: true, site, action });
    }

    if (action === "delete") {
      await runCmd("rm", ["-f", enabledPath], { sudo: true });
      await runCmdOrThrow("rm", ["-f", availPath], { sudo: true });
      await runCmd("systemctl", ["reload", "nginx"], { sudo: true });
      await writeAuditLog({
        userId: auth.user.id,
        userEmail: auth.user.email,
        category: "nginx",
        action: "delete_site",
        target: site,
        status: "success",
        ipAddress: ip,
      });
      return NextResponse.json({ ok: true, site, action });
    }

    return NextResponse.json(
      { error: `Unsupported action: ${action}` },
      { status: 400 }
    );
  } catch (err) {
    await writeAuditLog({
      userId: auth.user.id,
      userEmail: auth.user.email,
      category: "nginx",
      action: body.action || "unknown",
      target: body.site || null,
      status: "failure",
      errorMessage: err instanceof Error ? err.message : "Nginx error",
      ipAddress: ip,
    });
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Nginx operation failed" },
      { status: 500 }
    );
  }
}
