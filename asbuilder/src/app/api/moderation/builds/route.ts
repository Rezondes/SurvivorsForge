import { db, fail, json } from "@/server/auth";
import { guard } from "@/server/admin";

const SIZE = 25;
type Row = { id: string; name: string; class: string; spec: string | null; hidden: boolean; featured: boolean; created_at: string; owner: string; tag: string; rating_sum: number; rating_count: number };

// All shared builds, hidden ones included. ?filter=all|hidden &q= &page=
export async function GET(req: Request) {
  const g = await guard(req); if (g) return g;
  try {
    const q = new URL(req.url).searchParams;
    const hiddenOnly = q.get("filter") === "hidden";
    const page = Math.min(Math.max(parseInt(q.get("page") ?? "1", 10) || 1, 1), 1000);
    const term = (q.get("q") ?? "").trim().slice(0, 40);
    const pat = "%" + term.replace(/[\%_]/g, (c) => "\\" + c) + "%";
    const rows = (await db()`
      SELECT b.id, b.name, b.class, b.spec, b.hidden, b.featured, b.created_at, b.rating_sum, b.rating_count, u.name AS owner, u.tag
      FROM builds b JOIN users u ON u.id = b.owner_id
      WHERE (NOT ${hiddenOnly} OR b.hidden) AND (${term} = '' OR b.name ILIKE ${pat} ESCAPE '\\' OR b.id = ${term} OR (u.name || '#' || u.tag) ILIKE ${pat} ESCAPE '\\')
      ORDER BY b.created_at DESC, b.id LIMIT ${SIZE + 1} OFFSET ${(page - 1) * SIZE}`) as Row[];
    return json({
      items: rows.slice(0, SIZE).map((r) => ({
        id: r.id, name: r.name, class: r.class, spec: r.spec, hidden: r.hidden, featured: !!r.featured, at: r.created_at, owner: `${r.owner}#${r.tag}`,
        avg: r.rating_count ? r.rating_sum / r.rating_count : 0, count: r.rating_count,
      })),
      more: rows.length > SIZE,
    });
  } catch { return fail(500, "Server error"); }
}
