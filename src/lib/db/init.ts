import fs from "node:fs";
import path from "node:path";
import { getPool } from "./pool";
import { hashPassword } from "../auth/crypto";

const globalForInit = globalThis as unknown as {
  __serveropsDbInitPromise?: Promise<void>;
};

async function runInit(): Promise<void> {
  const pool = getPool();
  const schemaPath = path.join(process.cwd(), "src", "lib", "db", "schema.sql");
  const schemaSql = fs.readFileSync(schemaPath, "utf8");
  await pool.query(schemaSql);

  const countRes = await pool.query<{ count: string }>(
    "SELECT COUNT(*)::text AS count FROM users"
  );
  const userCount = Number(countRes.rows[0]?.count ?? "0");

  if (userCount === 0) {
    const email = (process.env.ADMIN_EMAIL || "admin@serverops.local").trim().toLowerCase();
    const password = process.env.ADMIN_PASSWORD;
    const name = process.env.ADMIN_NAME || "ServerOps Admin";

    if (!password) {
      if (process.env.NODE_ENV === "production") {
        throw new Error(
          "ADMIN_PASSWORD must be set when initializing an empty users table in production."
        );
      }
      console.warn(
        `[ServerOps] Seeding default dev admin (${email}) because ADMIN_PASSWORD is not set.`
      );
    }

    const finalPassword = password || "Admin123456!";
    const passwordHash = hashPassword(finalPassword);

    await pool.query(
      `INSERT INTO users (email, name, password_hash, role, is_active)
       VALUES ($1, $2, $3, 'admin', TRUE)
       ON CONFLICT (email) DO NOTHING`,
      [email, name, passwordHash]
    );
  }
}

export async function ensureDbInitialized(): Promise<void> {
  if (!globalForInit.__serveropsDbInitPromise) {
    globalForInit.__serveropsDbInitPromise = runInit().catch((err) => {
      globalForInit.__serveropsDbInitPromise = undefined;
      throw err;
    });
  }
  return globalForInit.__serveropsDbInitPromise;
}
