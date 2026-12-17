import { db, fail, json } from "@/server/auth";
import { guard } from "@/server/admin";

export async function GET(req: Request) {
  const g = await guard(req); if (g) return g;
  try {
    const rows = await db()`SELECT at, action, detail, ip FROM admin_log ORDER BY id DESC LIMIT 100`;
    return json({ items: rows });
  } catch { return fail(500, "Server error"); }
}
