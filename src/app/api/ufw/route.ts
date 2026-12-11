import { NextRequest, NextResponse } from "next/server";
import { getClientIp, requireAuth } from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/audit";
import { isLinux, runCmd, runCmdOrThrow } from "@/lib/ops/runner";
import { assertSafeIpOrAny, assertSafeUfwPort } from "@/lib/ops/validators";
import { proxyToRemoteIfSelected } from "@/lib/ops/hubProxy";

interface UfwRule {
  number: number;
  to: string;
  action: string;
  from: string;
  v6: boolean;
}

function parseUfwNumbered(output: string): UfwRule[] {
  const rules: UfwRule[] = [];
  for (const line of output.split("\n")) {
    const match = line.match(/^\[\s*(\d+)\]\s+(.+?)\s{2,}(ALLOW|DENY|REJECT|LIMIT)\s+(?:IN|OUT)?\s*(.+)$/i);
    if (!match) continue;
    const num = Number(match[1]);
    const to = match[2].trim();
    const action = match[3].trim().toUpperCase();
    const from = match[4].trim();
    rules.push({
      number: num,
      to,
      action,
      from,
      v6: to.includes("(v6)") || from.includes("(v6)"),
    });
  }
  return rules;
}

export async function GET(req: NextRequest) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;
  const proxied = await proxyToRemoteIfSelected(req);
  if (proxied) return proxied;

  if (!isLinux()) {
    return NextResponse.json({
      linux: false,
      message: "UFW firewall management is only available on Linux hosts.",
      active: false,
      rules: [],
    });
  }

  try {
    const [verboseRes, numberedRes] = await Promise.all([
      runCmd("ufw", ["status", "verbose"], { sudo: true }),
      runCmd("ufw", ["status", "numbered"], { sudo: true }),
    ]);

    const verboseText = verboseRes.stdout || verboseRes.stderr;
    const active = /^Status:\s*active/im.test(verboseText);
    const defaultMatch = verboseText.match(/^Default:\s*(.+)$/im);

    return NextResponse.json({
      linux: true,
      active,
      defaults: defaultMatch ? defaultMatch[1].trim() : "",
      rawStatus: verboseText,
      rules: parseUfwNumbered(numberedRes.stdout || ""),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to query UFW" },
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
      { error: "UFW operations require a Linux host." },
      { status: 400 }
    );
  }

  let body: {
    action?: string;
    ruleAction?: "allow" | "deny" | "reject" | "limit";
    port?: string;
    fromIp?: string;
    ruleNumber?: number;
  } = {};

  try {
    body = (await req.json()) as typeof body;
    const action = body.action || "";

    if (action === "enable") {
      await runCmdOrThrow("ufw", ["--force", "enable"], { sudo: true });
      await writeAuditLog({
        userId: auth.user.id,
        userEmail: auth.user.email,
        category: "ufw",
        action: "enable",
        status: "success",
        ipAddress: ip,
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "disable") {
      await runCmdOrThrow("ufw", ["disable"], { sudo: true });
      await writeAuditLog({
        userId: auth.user.id,
        userEmail: auth.user.email,
        category: "ufw",
        action: "disable",
        status: "success",
        ipAddress: ip,
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "reload") {
      await runCmdOrThrow("ufw", ["reload"], { sudo: true });
      await writeAuditLog({
        userId: auth.user.id,
        userEmail: auth.user.email,
        category: "ufw",
        action: "reload",
        status: "success",
        ipAddress: ip,
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "delete") {
      const num = Number(body.ruleNumber);
      if (!Number.isInteger(num) || num < 1) {
        return NextResponse.json(
          { error: "Valid ruleNumber is required." },
          { status: 400 }
        );
      }
      await runCmdOrThrow("ufw", ["--force", "delete", String(num)], {
        sudo: true,
      });
      await writeAuditLog({
        userId: auth.user.id,
        userEmail: auth.user.email,
        category: "ufw",
        action: "delete_rule",
        target: `#${num}`,
        status: "success",
        ipAddress: ip,
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "add" || action === "update") {
      const ruleAction = body.ruleAction || "allow";
      if (!["allow", "deny", "reject", "limit"].includes(ruleAction)) {
        return NextResponse.json(
          { error: "Invalid ruleAction." },
          { status: 400 }
        );
      }
      const port = assertSafeUfwPort(body.port || "");
      const fromIp = body.fromIp ? assertSafeIpOrAny(body.fromIp) : "any";

      if (action === "update") {
        const num = Number(body.ruleNumber);
        if (!Number.isInteger(num) || num < 1) {
          return NextResponse.json(
            { error: "Valid ruleNumber is required for update." },
            { status: 400 }
          );
        }
        await runCmdOrThrow("ufw", ["--force", "delete", String(num)], {
          sudo: true,
        });
      }

      const args =
        fromIp === "any"
          ? [ruleAction, port]
          : [ruleAction, "from", fromIp, "to", "any", "port", port.replace(/\/(tcp|udp)$/, "")];

      if (fromIp !== "any" && /\/(tcp|udp)$/.test(port)) {
        const proto = port.endsWith("/udp") ? "udp" : "tcp";
        args.push("proto", proto);
      }

      await runCmdOrThrow("ufw", args, { sudo: true });
      await writeAuditLog({
        userId: auth.user.id,
        userEmail: auth.user.email,
        category: "ufw",
        action: action === "update" ? "update_rule" : "add_rule",
        target: `${ruleAction} ${port} from ${fromIp}`,
        status: "success",
        ipAddress: ip,
      });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json(
      { error: `Unsupported action: ${action}` },
      { status: 400 }
    );
  } catch (err) {
    await writeAuditLog({
      userId: auth.user.id,
      userEmail: auth.user.email,
      category: "ufw",
      action: body.action || "unknown",
      status: "failure",
      errorMessage: err instanceof Error ? err.message : "UFW error",
      ipAddress: ip,
    });
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "UFW operation failed" },
      { status: 500 }
    );
  }
}
