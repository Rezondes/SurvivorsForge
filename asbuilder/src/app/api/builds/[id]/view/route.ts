import { currentUser, db, fail, json, limited, readOnly, sameOrigin } from "@/server/auth";
import { ID_RE } from "@/server/builds";

// Counts one view of a public build (the page itself is cached, so the browser calls this once per tab session).
// The owner's own opens are not counted. Returns the current total.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return fail(403, "Forbidden");
  const ro = readOnly(); if (ro) return ro;
  try {
    const { id } = await params;
    if (!ID_RE.test(id)) return fail(404, "Not found");
    if (await limited(req, "view", 120)) return fail(429, "Too many attempts. Try again later.");
    const sql = db();
    // one counted view per visitor and build per hour: rotating through opens must not inflate "Most viewed"
    if (await limited(req, "view:" + id, 1)) {
      const cur = ((await sql`SELECT views FROM builds WHERE id = ${id} AND NOT hidden`) as { views: number }[])[0];
      return cur ? json({ views: cur.views }) : fail(404, "Not found");
    }
    const u = await currentUser();
    const row = ((u
      ? await sql`UPDATE builds SET views = views + (owner_id <> ${u.id})::integer WHERE id = ${id} AND NOT hidden RETURNING views`
      : await sql`UPDATE builds SET views = views + 1 WHERE id = ${id} AND NOT hidden RETURNING views`) as { views: number }[])[0];
    if (!row) return fail(404, "Not found");
    return json({ views: row.views });
  } catch { return fail(500, "Server error"); }
}
