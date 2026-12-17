import { db, fail, json } from "@/server/auth";
import { guard } from "@/server/admin";

export async function GET(req: Request) {
  const g = await guard(req); if (g) return g;
  try {
    const r = ((await db()`
      SELECT
        (SELECT count(*)::int FROM builds WHERE NOT hidden) AS public_builds,
        (SELECT count(*)::int FROM builds WHERE hidden) AS hidden_builds,
        (SELECT count(*)::int FROM builds WHERE created_at > utc_now(interval '-24 hours')) AS builds24,
        (SELECT count(*)::int FROM users) AS users,
        (SELECT count(*)::int FROM users WHERE created_at > utc_now(interval '-24 hours')) AS users24`)) as Record<string, number>[];
    return json(r[0]);
  } catch { return fail(500, "Server error"); }
}
