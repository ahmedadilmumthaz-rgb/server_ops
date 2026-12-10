import { connection, NextResponse } from "next/server";
import { query } from "@/lib/db/pool";

export async function GET() {
  await connection();
  try {
    await query("SELECT 1");
    return NextResponse.json({ status: "ok", db: "connected" });
  } catch (err) {
    return NextResponse.json(
      { status: "error", error: err instanceof Error ? err.message : "DB error" },
      { status: 500 }
    );
  }
}
