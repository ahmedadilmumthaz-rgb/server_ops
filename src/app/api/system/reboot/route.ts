import { NextRequest, NextResponse } from "next/server";
import { getClientIp, requireAdmin } from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/audit";
import { isLinux, runCmdOrThrow } from "@/lib/ops/runner";
import { proxyToRemoteIfSelected } from "@/lib/ops/hubProxy";

export async function POST(req: NextRequest) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;
  const proxied = await proxyToRemoteIfSelected(req);
  if (proxied) return proxied;
  const ip = getClientIp(req);

  try {
    const body = (await req.json()) as { confirm?: string };
    if (body.confirm !== "REBOOT") {
      return NextResponse.json(
        { error: 'Confirmation text "REBOOT" is required.' },
        { status: 400 }
      );
    }

    if (!isLinux()) {
      await writeAuditLog({
        userId: auth.user.id,
        userEmail: auth.user.email,
        category: "system",
        action: "reboot_blocked_non_linux",
        status: "failure",
        errorMessage: "Server reboot is only supported on Linux hosts.",
        ipAddress: ip,
      });
      return NextResponse.json(
        { error: "Server reboot is only supported on Linux baremetal hosts." },
        { status: 400 }
      );
    }

    await writeAuditLog({
      userId: auth.user.id,
      userEmail: auth.user.email,
      category: "system",
      action: "server_reboot",
      target: "host",
      status: "success",
      ipAddress: ip,
    });

    await runCmdOrThrow("systemctl", ["reboot"], { sudo: true });

    return NextResponse.json({
      ok: true,
      message: "Reboot command issued. Server will go offline momentarily.",
    });
  } catch (err) {
    await writeAuditLog({
      userId: auth.user.id,
      userEmail: auth.user.email,
      category: "system",
      action: "server_reboot",
      status: "failure",
      errorMessage: err instanceof Error ? err.message : "Reboot failed",
      ipAddress: ip,
    });
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Reboot failed" },
      { status: 500 }
    );
  }
}
