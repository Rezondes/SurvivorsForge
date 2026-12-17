import { revalidatePath } from "next/cache";
import { currentUser, db, fail, json, limited, readBody, readOnly, sameOrigin } from "@/server/auth";
import { ID_RE } from "@/server/builds";

type Params = { params: Promise<{ id: string }> };
type B = { owner_id: string; rating_sum: number; rating_count: number };
const find = async (id: string) =>
  ((await db()`SELECT owner_id, rating_sum, rating_count FROM builds WHERE id = ${id} AND NOT hidden`) as B[])[0];
const stats = (sum: number, count: number, mine: number | null, signedIn: boolean, isOwner: boolean) =>
  ({ avg: count ? sum / count : 0, count, mine, signedIn, own: isOwner });

// Average, count and the caller's own vote. Never cached (depends on the session).
export async function GET(_req: Request, { params }: Params) {
  try {
    const { id } = await params;
    if (!ID_RE.test(id)) return fail(404, "Not found");
    const b = await find(id);
    if (!b) return fail(404, "Not found");
    const u = await currentUser();
    const mine = u ? ((await db()`SELECT stars FROM ratings WHERE build_id = ${id} AND user_id = ${u.id}`) as { stars: number }[])[0]?.stars ?? null : null;
    return json(stats(b.rating_sum, b.rating_count, mine, !!u, !!u && String(u.id) === String(b.owner_id)));
  } catch { return fail(500, "Server error"); }
}

// Counters on builds are recomputed from ratings in the same transaction, so they cannot drift.
async function change(id: string, userId: string | number, stars: number | null) {
  const sql = db();
  const res = (await sql.transaction([
    sql`SELECT id FROM builds WHERE id = ${id} FOR UPDATE`,
    stars === null
      ? sql`DELETE FROM ratings WHERE build_id = ${id} AND user_id = ${userId}`
      : sql`INSERT INTO ratings (build_id, user_id, stars) VALUES (${id}, ${userId}, ${stars})
            ON CONFLICT (build_id, user_id) DO UPDATE SET stars = EXCLUDED.stars, updated_at = utc_now()`,
    sql`UPDATE builds SET
          rating_sum = (SELECT coalesce(sum(stars), 0) FROM ratings WHERE build_id = ${id}),
          rating_count = (SELECT count(*)::int FROM ratings WHERE build_id = ${id})
        WHERE id = ${id} RETURNING rating_sum, rating_count`,
  ])) as unknown[][];
  return (res[2] as { rating_sum: number; rating_count: number }[])[0];
}

async function guard(req: Request, params: Params["params"]) {
  if (!sameOrigin(req)) return { r: fail(403, "Forbidden") };
  const ro = readOnly(); if (ro) return { r: ro };
  const { id } = await params;
  if (!ID_RE.test(id)) return { r: fail(404, "Not found") };
  const u = await currentUser();
  if (!u) return { r: fail(401, "Sign in to rate builds.") };
  if (await limited(req, "rate", 60)) return { r: fail(429, "Too many attempts. Try again later.") };
  const b = await find(id);
  if (!b) return { r: fail(404, "Not found") };
  if (String(b.owner_id) === String(u.id)) return { r: fail(403, "You cannot rate your own build.") };
  return { id, u };
}

export async function PUT(req: Request, { params }: Params) {
  try {
    const g = await guard(req, params);
    if (g.r) return g.r;
    const stars = (await readBody(req))?.stars;
    if (typeof stars !== "number" || !Number.isInteger(stars) || stars < 1 || stars > 5) return fail(400, "Bad request");
    const s = await change(g.id!, g.u!.id, stars);
    revalidatePath(`/b/${g.id}`);
    return json(stats(s.rating_sum, s.rating_count, stars, true, false));
  } catch { return fail(500, "Server error"); }
}

export async function DELETE(req: Request, { params }: Params) {
  try {
    const g = await guard(req, params);
    if (g.r) return g.r;
    const s = await change(g.id!, g.u!.id, null);
    revalidatePath(`/b/${g.id}`);
    return json(stats(s.rating_sum, s.rating_count, null, true, false));
  } catch { return fail(500, "Server error"); }
}
