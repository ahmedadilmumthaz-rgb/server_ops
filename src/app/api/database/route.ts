import { NextRequest, NextResponse } from "next/server";
import { getClientIp, requireAdmin, requireAuth } from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/audit";
import { query } from "@/lib/db/pool";
import { isLinux, runCmdOrThrow } from "@/lib/ops/runner";
import { assertSafeDbIdentifier } from "@/lib/ops/validators";
import { proxyToRemoteIfSelected } from "@/lib/ops/hubProxy";

export async function GET(req: NextRequest) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;
  const proxied = await proxyToRemoteIfSelected(req);
  if (proxied) return proxied;

  try {
    const [versionRes, dbsRes, activityRes, rolesRes, tablesRes] =
      await Promise.all([
        query<{ version: string; current_db: string }>(
          "SELECT version() AS version, current_database() AS current_db"
        ),
        query<{
          name: string;
          owner: string;
          size_bytes: string;
          size_pretty: string;
        }>(
          `SELECT d.datname AS name,
                  pg_catalog.pg_get_userbyid(d.datdba) AS owner,
                  pg_database_size(d.datname)::text AS size_bytes,
                  pg_size_pretty(pg_database_size(d.datname)) AS size_pretty
           FROM pg_database d
           WHERE d.datistemplate = FALSE
           ORDER BY pg_database_size(d.datname) DESC`
        ),
        query<{
          pid: number;
          datname: string | null;
          usename: string | null;
          client_addr: string | null;
          state: string | null;
          query: string | null;
          backend_start: Date | null;
        }>(
          `SELECT pid, datname, usename, client_addr::text, state,
                  LEFT(query, 200) AS query, backend_start
           FROM pg_stat_activity
           WHERE pid <> pg_backend_pid()
           ORDER BY backend_start DESC NULLS LAST
           LIMIT 50`
        ),
        query<{
          rolname: string;
          rolsuper: boolean;
          rolcanlogin: boolean;
          rolcreatedb: boolean;
        }>(
          `SELECT rolname, rolsuper, rolcanlogin, rolcreatedb
           FROM pg_roles
           WHERE rolname NOT LIKE 'pg_%'
           ORDER BY rolname`
        ),
        query<{
          table_name: string;
          row_estimate: number;
          total_size: string;
        }>(
          `SELECT relname AS table_name,
                  n_live_tup::int AS row_estimate,
                  pg_size_pretty(pg_total_relation_size(relid)) AS total_size
           FROM pg_stat_user_tables
           ORDER BY pg_total_relation_size(relid) DESC`
        ),
      ]);

    return NextResponse.json({
      version: versionRes.rows[0]?.version || "PostgreSQL",
      currentDatabase: versionRes.rows[0]?.current_db || "",
      databases: dbsRes.rows,
      activity: activityRes.rows,
      roles: rolesRes.rows,
      tables: tablesRes.rows,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to inspect PostgreSQL" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;
  const proxied = await proxyToRemoteIfSelected(req);
  if (proxied) return proxied;
  const ip = getClientIp(req);

  let body: {
    action?: string;
    name?: string;
    owner?: string;
    password?: string;
    canLogin?: boolean;
    createDb?: boolean;
    pid?: number;
  } = {};

  try {
    body = (await req.json()) as typeof body;
    const action = body.action || "";

    if (action === "restart_service" || action === "reload_service") {
      if (!isLinux()) {
        return NextResponse.json(
          { error: "Service restart/reload is only supported on Linux hosts." },
          { status: 400 }
        );
      }
      const sysAction = action === "restart_service" ? "restart" : "reload";
      await runCmdOrThrow("systemctl", [sysAction, "postgresql"], { sudo: true });
      await writeAuditLog({
        userId: auth.user.id,
        userEmail: auth.user.email,
        category: "database",
        action,
        target: "postgresql.service",
        status: "success",
        ipAddress: ip,
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "terminate_pid") {
      const pid = Number(body.pid);
      if (!Number.isInteger(pid) || pid <= 0) {
        return NextResponse.json({ error: "Valid PID required." }, { status: 400 });
      }
      await query("SELECT pg_terminate_backend($1)", [pid]);
      await writeAuditLog({
        userId: auth.user.id,
        userEmail: auth.user.email,
        category: "database",
        action: "terminate_pid",
        target: String(pid),
        status: "success",
        ipAddress: ip,
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "create_db") {
      const dbName = assertSafeDbIdentifier(body.name || "", "database name");
      const owner = body.owner
        ? assertSafeDbIdentifier(body.owner, "owner role")
        : null;
      const sql = owner
        ? `CREATE DATABASE "${dbName}" OWNER "${owner}"`
        : `CREATE DATABASE "${dbName}"`;
      await query(sql);
      await writeAuditLog({
        userId: auth.user.id,
        userEmail: auth.user.email,
        category: "database",
        action: "create_db",
        target: dbName,
        status: "success",
        ipAddress: ip,
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "drop_db") {
      const dbName = assertSafeDbIdentifier(body.name || "", "database name");
      if (["postgres", "template0", "template1"].includes(dbName)) {
        return NextResponse.json(
          { error: `Cannot drop protected system database "${dbName}".` },
          { status: 400 }
        );
      }
      await query(`DROP DATABASE "${dbName}"`);
      await writeAuditLog({
        userId: auth.user.id,
        userEmail: auth.user.email,
        category: "database",
        action: "drop_db",
        target: dbName,
        status: "success",
        ipAddress: ip,
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "create_role" || action === "update_role") {
      const roleName = assertSafeDbIdentifier(body.name || "", "role name");
      const loginClause = body.canLogin === false ? "NOLOGIN" : "LOGIN";
      const createdbClause = body.createDb ? "CREATEDB" : "NOCREATEDB";
      const escapedPwd = body.password
        ? `'${body.password.replace(/'/g, "''")}'`
        : null;

      if (action === "create_role") {
        const pwdPart = escapedPwd ? ` PASSWORD ${escapedPwd}` : "";
        await query(
          `CREATE ROLE "${roleName}" WITH ${loginClause} ${createdbClause}${pwdPart}`
        );
      } else {
        const pwdPart = escapedPwd ? ` PASSWORD ${escapedPwd}` : "";
        await query(
          `ALTER ROLE "${roleName}" WITH ${loginClause} ${createdbClause}${pwdPart}`
        );
      }

      await writeAuditLog({
        userId: auth.user.id,
        userEmail: auth.user.email,
        category: "database",
        action,
        target: roleName,
        status: "success",
        ipAddress: ip,
      });
      return NextResponse.json({ ok: true });
    }

    if (action === "drop_role") {
      const roleName = assertSafeDbIdentifier(body.name || "", "role name");
      if (roleName === "postgres") {
        return NextResponse.json(
          { error: 'Cannot drop protected role "postgres".' },
          { status: 400 }
        );
      }
      await query(`DROP ROLE "${roleName}"`);
      await writeAuditLog({
        userId: auth.user.id,
        userEmail: auth.user.email,
        category: "database",
        action: "drop_role",
        target: roleName,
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
      category: "database",
      action: body.action || "unknown",
      target: body.name || null,
      status: "failure",
      errorMessage: err instanceof Error ? err.message : "Database error",
      ipAddress: ip,
    });
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Database operation failed" },
      { status: 500 }
    );
  }
}
