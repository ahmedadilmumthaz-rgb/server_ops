import { NextRequest, NextResponse } from "next/server";
import { hashPassword } from "@/lib/auth/crypto";
import { getClientIp, requireAdmin } from "@/lib/auth/session";
import { writeAuditLog } from "@/lib/audit";
import { query } from "@/lib/db/pool";

export async function GET() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const res = await query<{
    id: number;
    email: string;
    name: string;
    role: "admin" | "operator";
    is_active: boolean;
    last_login_at: Date | null;
    created_at: Date;
  }>(
    `SELECT id, email, name, role, is_active, last_login_at, created_at
     FROM users
     ORDER BY id ASC`
  );

  return NextResponse.json({ users: res.rows });
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;
  const ip = getClientIp(req);

  try {
    const body = (await req.json()) as {
      email?: string;
      name?: string;
      password?: string;
      role?: "admin" | "operator";
    };
    const email = (body.email || "").trim().toLowerCase();
    const name = (body.name || "").trim();
    const password = body.password || "";
    const role = body.role === "admin" ? "admin" : "operator";

    if (!email || !name || password.length < 8) {
      return NextResponse.json(
        { error: "Email, name, and a password (min 8 chars) are required." },
        { status: 400 }
      );
    }

    const passwordHash = hashPassword(password);
    const created = await query<{ id: number }>(
      `INSERT INTO users (email, name, password_hash, role, is_active)
       VALUES ($1, $2, $3, $4, TRUE)
       RETURNING id`,
      [email, name, passwordHash, role]
    );

    await writeAuditLog({
      userId: auth.user.id,
      userEmail: auth.user.email,
      category: "users",
      action: "create_user",
      target: email,
      details: { role },
      status: "success",
      ipAddress: ip,
    });

    return NextResponse.json({ ok: true, id: created.rows[0]?.id });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create user" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;
  const ip = getClientIp(req);

  try {
    const body = (await req.json()) as {
      id?: number;
      name?: string;
      role?: "admin" | "operator";
      is_active?: boolean;
      password?: string;
    };
    const id = Number(body.id);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "Valid user id required." }, { status: 400 });
    }

    if (id === auth.user.id && body.is_active === false) {
      return NextResponse.json(
        { error: "You cannot deactivate your own account." },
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
    if (body.role !== undefined) {
      updates.push(`role = $${idx++}`);
      params.push(body.role === "admin" ? "admin" : "operator");
    }
    if (body.is_active !== undefined) {
      updates.push(`is_active = $${idx++}`);
      params.push(Boolean(body.is_active));
    }
    if (body.password && body.password.length >= 8) {
      updates.push(`password_hash = $${idx++}`);
      params.push(hashPassword(body.password));
    }

    params.push(id);
    await query(
      `UPDATE users SET ${updates.join(", ")} WHERE id = $${idx}`,
      params
    );

    await writeAuditLog({
      userId: auth.user.id,
      userEmail: auth.user.email,
      category: "users",
      action: "update_user",
      target: String(id),
      status: "success",
      ipAddress: ip,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update user" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;
  const ip = getClientIp(req);

  const id = Number(req.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "Valid user id required." }, { status: 400 });
  }
  if (id === auth.user.id) {
    return NextResponse.json(
      { error: "You cannot delete your own account." },
      { status: 400 }
    );
  }

  await query("DELETE FROM users WHERE id = $1", [id]);
  await writeAuditLog({
    userId: auth.user.id,
    userEmail: auth.user.email,
    category: "users",
    action: "delete_user",
    target: String(id),
    status: "success",
    ipAddress: ip,
  });

  return NextResponse.json({ ok: true });
}
