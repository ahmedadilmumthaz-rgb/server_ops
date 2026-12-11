import { query } from "./db/pool";

export type AuditCategory =
  | "auth"
  | "system"
  | "systemctl"
  | "nginx"
  | "ufw"
  | "pm2"
  | "database"
  | "users";

export interface AuditLogInput {
  userId?: number | null;
  userEmail?: string | null;
  category: AuditCategory;
  action: string;
  target?: string | null;
  details?: Record<string, unknown> | null;
  status: "success" | "failure";
  errorMessage?: string | null;
  ipAddress?: string | null;
}

export async function writeAuditLog(entry: AuditLogInput): Promise<void> {
  try {
    await query(
      `INSERT INTO audit_logs
         (user_id, user_email, category, action, target, details, status, error_message, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        entry.userId && entry.userId > 0 ? entry.userId : null,
        entry.userEmail ?? null,
        entry.category,
        entry.action,
        entry.target ?? null,
        entry.details ? JSON.stringify(entry.details) : null,
        entry.status,
        entry.errorMessage ?? null,
        entry.ipAddress ?? null,
      ]
    );
  } catch (err) {
    console.error("[ServerOps] Failed to write audit log:", err);
  }
}
