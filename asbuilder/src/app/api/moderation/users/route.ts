import { db, fail, json } from "@/server/auth";
import { guard } from "@/server/admin";

const SIZE = 25;
type Row = { id: string; name: string; tag: string; created_at: string; builds: number };

// Accounts with their shared-build count. ?q= &page=
export async function GET(req: Request) {
  const g = await guard(req); if (g) return g;
  try {
    const q = new URL(req.url).searchParams;
    const page = Math.min(Math.max(parseInt(q.get("page") ?? "1", 10) || 1, 1), 1000);
    const term = (q.get("q") ?? "").trim().slice(0, 40);
    const pat = "%" + term.replace(/[\%_]/g, (c) => "\\" + c) + "%";
    const rows = (await db()`
      SELECT u.id, u.name, u.tag, u.created_at, (SELECT count(*)::int FROM builds b WHERE b.owner_id = u.id) AS builds
      FROM users u WHERE ${term} = '' OR (u.name || '#' || u.tag) ILIKE ${pat} ESCAPE '\\'
      ORDER BY u.created_at DESC, u.id LIMIT ${SIZE + 1} OFFSET ${(page - 1) * SIZE}`) as Row[];
    return json({ items: rows.slice(0, SIZE).map((r) => ({ id: r.id, name: `${r.name}#${r.tag}`, at: r.created_at, builds: r.builds })), more: rows.length > SIZE });
  } catch { return fail(500, "Server error"); }
}
