import { revalidatePath } from "next/cache";
import { currentUser, db, fail, json, limited, readBody, readOnly, sameOrigin, turnstile } from "@/server/auth";
import { spellKeysOf } from "@/lib";
import { MAX_BODY, MAX_PUBLISHED, MAX_SPELL_FILTER, PAGE_SIZE, newPublicId, specOf, specsOf, spellsCol, validateBuild } from "@/server/builds";
import { CLASSES, isOldRow } from "@/lib";

// Public gallery: newest or top-rated (Bayesian, C=3 m=3), optional class + spec filter, CDN-cached.
type Row = { id: string; name: string; class: string; spec: string | null; created_at: string; updated_at: string; talent: string; owner: string; tag: string; rating_sum: number; rating_count: number; views: number };
export async function GET(req: Request) {
  try {
    const q = new URL(req.url).searchParams;
    const cls = q.get("class") ?? "";
    const spec = q.get("spec") ?? "";
    const sort = q.get("sort") ?? "new";
    if (cls && !CLASSES.some((c) => c.key === cls)) return fail(400, "Bad request");
    if (spec && (!cls || !specsOf(cls).includes(spec))) return fail(400, "Bad request");
    // spells=a,b,c : build must use all of them (class required, keys must be spells of that class, at most 6)
    const want = [...new Set((q.get("spells") ?? "").split(",").filter(Boolean))];
    if (want.length > MAX_SPELL_FILTER || (want.length && (!cls || !want.every((k) => spellKeysOf(cls).includes(k))))) return fail(400, "Bad request");
    const [n0, n1, n2, n3, n4, n5] = Array.from({ length: MAX_SPELL_FILTER }, (_, i) => (want[i] ? `,${want[i]},` : ""));
    if (sort !== "new" && sort !== "top" && sort !== "views") return fail(400, "Bad request");
    const page = Math.min(Math.max(parseInt(q.get("page") ?? "1", 10) || 1, 1), 500);
    const term = (q.get("q") ?? "").trim().slice(0, 40);
    if ([...term].some((c) => c.charCodeAt(0) < 32)) return fail(400, "Bad request");
    const pat = "%" + term.replace(/[\%_]/g, (c) => "\\" + c) + "%"; // LIKE wildcards in the term are literal
    // searches/spell filters make every URL unique and skip the CDN cache: cap them per visitor
    if ((term || want.length) && (await limited(req, "galsearch", 240))) return fail(429, "Too many attempts. Try again later.");
    const sql = db();
    const list = async (feat: number, sort: string, lim: number, off: number) => (sort === "top"
      ? await sql`
        SELECT b.id, b.name, b.class, b.spec, b.created_at, b.updated_at, b.talent, b.rating_sum, b.rating_count, b.views, u.name AS owner, u.tag
        FROM builds b JOIN users u ON u.id = b.owner_id
        WHERE NOT b.hidden AND b.featured = ${feat} AND (${cls} = '' OR b.class = ${cls}) AND (${spec} = '' OR b.spec = ${spec}) AND (${term} = '' OR b.name ILIKE ${pat} ESCAPE '\\' OR u.name ILIKE ${pat} ESCAPE '\\' OR (u.name || '#' || u.tag) ILIKE ${pat} ESCAPE '\\') AND (${n0} = '' OR strpos(b.spells, ${n0}) > 0) AND (${n1} = '' OR strpos(b.spells, ${n1}) > 0) AND (${n2} = '' OR strpos(b.spells, ${n2}) > 0) AND (${n3} = '' OR strpos(b.spells, ${n3}) > 0) AND (${n4} = '' OR strpos(b.spells, ${n4}) > 0) AND (${n5} = '' OR strpos(b.spells, ${n5}) > 0)
        ORDER BY (b.rating_sum + 9.0) / (b.rating_count + 3.0) DESC, b.rating_count DESC, b.created_at DESC, b.id LIMIT ${lim} OFFSET ${off}`
      : sort === "views"
      ? await sql`
        SELECT b.id, b.name, b.class, b.spec, b.created_at, b.updated_at, b.talent, b.rating_sum, b.rating_count, b.views, u.name AS owner, u.tag
        FROM builds b JOIN users u ON u.id = b.owner_id
        WHERE NOT b.hidden AND b.featured = ${feat} AND (${cls} = '' OR b.class = ${cls}) AND (${spec} = '' OR b.spec = ${spec}) AND (${term} = '' OR b.name ILIKE ${pat} ESCAPE '\\' OR u.name ILIKE ${pat} ESCAPE '\\' OR (u.name || '#' || u.tag) ILIKE ${pat} ESCAPE '\\') AND (${n0} = '' OR strpos(b.spells, ${n0}) > 0) AND (${n1} = '' OR strpos(b.spells, ${n1}) > 0) AND (${n2} = '' OR strpos(b.spells, ${n2}) > 0) AND (${n3} = '' OR strpos(b.spells, ${n3}) > 0) AND (${n4} = '' OR strpos(b.spells, ${n4}) > 0) AND (${n5} = '' OR strpos(b.spells, ${n5}) > 0)
        ORDER BY b.views DESC, b.created_at DESC, b.id LIMIT ${lim} OFFSET ${off}`
      : await sql`
        SELECT b.id, b.name, b.class, b.spec, b.created_at, b.updated_at, b.talent, b.rating_sum, b.rating_count, b.views, u.name AS owner, u.tag
        FROM builds b JOIN users u ON u.id = b.owner_id
        WHERE NOT b.hidden AND b.featured = ${feat} AND (${cls} = '' OR b.class = ${cls}) AND (${spec} = '' OR b.spec = ${spec}) AND (${term} = '' OR b.name ILIKE ${pat} ESCAPE '\\' OR u.name ILIKE ${pat} ESCAPE '\\' OR (u.name || '#' || u.tag) ILIKE ${pat} ESCAPE '\\') AND (${n0} = '' OR strpos(b.spells, ${n0}) > 0) AND (${n1} = '' OR strpos(b.spells, ${n1}) > 0) AND (${n2} = '' OR strpos(b.spells, ${n2}) > 0) AND (${n3} = '' OR strpos(b.spells, ${n3}) > 0) AND (${n4} = '' OR strpos(b.spells, ${n4}) > 0) AND (${n5} = '' OR strpos(b.spells, ${n5}) > 0)
        ORDER BY b.created_at DESC, b.id LIMIT ${lim} OFFSET ${off}`) as Row[];
    const count = async (feat: number) => Number(((await sql`
      SELECT COUNT(*) AS n FROM builds b JOIN users u ON u.id = b.owner_id
      WHERE NOT b.hidden AND b.featured = ${feat} AND (${cls} = '' OR b.class = ${cls}) AND (${spec} = '' OR b.spec = ${spec}) AND (${term} = '' OR b.name ILIKE ${pat} ESCAPE '\\' OR u.name ILIKE ${pat} ESCAPE '\\' OR (u.name || '#' || u.tag) ILIKE ${pat} ESCAPE '\\') AND (${n0} = '' OR strpos(b.spells, ${n0}) > 0) AND (${n1} = '' OR strpos(b.spells, ${n1}) > 0) AND (${n2} = '' OR strpos(b.spells, ${n2}) > 0) AND (${n3} = '' OR strpos(b.spells, ${n3}) > 0) AND (${n4} = '' OR strpos(b.spells, ${n4}) > 0) AND (${n5} = '' OR strpos(b.spells, ${n5}) > 0)`) as { n: number }[])[0]?.n ?? 0);
    // Page stream = admin-picked builds (padded to whole rows of 4) followed by the rest; every page takes 36 slots (9 rows).
    const [nf, nr] = await Promise.all([count(1), count(0)]);
    const pad = 4 * Math.ceil(nf / 4), a = (page - 1) * PAGE_SIZE;
    const fslots = Math.min(Math.max(pad - a, 0), PAGE_SIZE), lead = PAGE_SIZE - fslots;
    const nfeat = Math.min(fslots, nf - a), featured = nfeat > 0 ? await list(1, "new", nfeat, a) : [];
    const rows = lead ? await list(0, sort, lead + 1, Math.max(a - pad, 0)) : [];
    const pages = Math.max(1, Math.ceil((pad + nr) / PAGE_SIZE));
    const bypass = /^\d{1,14}$/.test(q.get("t") ?? "") && !(await limited(req, "galfresh", 60));
    const item = (r: Row) => ({
      id: r.id, name: r.name, class: r.class, spec: r.spec, at: r.created_at, owner: r.owner, tag: r.tag,
      avg: r.rating_count ? r.rating_sum / r.rating_count : 0, count: r.rating_count, views: r.views, old: isOldRow(r.class, r.talent, r.updated_at),
    });
    return Response.json(
      {
        featured: featured.map(item),
        items: rows.slice(0, lead).map(item),
        more: page < pages,
        pages,
      },
      // t=<ms>: cache bypass, limited per IP (over the limit it is ignored and the cached answer is served)
      // short CDN cache for visitors; a client that just published/unpublished/voted sends t=<ms> and skips the cache to see its own change
      { headers: { "Cache-Control": bypass ? "no-store" : "public, s-maxage=60, stale-while-revalidate=120" } },
    );
  } catch { return fail(500, "Server error"); }
}

// Publish (or update) one build: { uid, code (ASB2), talent }.
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail(403, "Forbidden");
  const ro = readOnly(); if (ro) return ro;
  try {
    const u = await currentUser();
    if (!u) return fail(401, "Sign in to share builds.");
    if (req.headers.get("x-asb-owner") !== String(u.id)) return fail(409, "Account changed. Reload the page.");
    if (await limited(req, "publish", 30)) return fail(429, "Too many attempts. Try again later.");
    const body = await readBody(req, MAX_BODY + 4096);
    if (!body) return fail(400, "Bad request");
    const ts = await turnstile(req, body.ts); if (ts) return ts;
    const uid = body.uid;
    if (typeof uid !== "string" || !/^[\w-]{1,40}$/.test(uid)) return fail(400, "Bad request");
    const v = validateBuild(body.code, body.talent);
    if ("error" in v) return fail(400, v.error);

    const sql = db();
    const spec = specOf(v.build.cls, v.talent), spells = spellsCol(v.build);
    let row = ((await sql`
      UPDATE builds SET class = ${v.build.cls}, name = ${v.build.name}, code = ${v.code}, talent = ${v.talent}, spec = ${spec}, spells = ${spells}, updated_at = utc_now()
      WHERE owner_id = ${u.id} AND uid = ${uid} RETURNING id`) as { id: string }[])[0];
    if (!row) {
      const n = ((await sql`SELECT count(*)::int AS n FROM builds WHERE owner_id = ${u.id}`) as { n: number }[])[0].n;
      if (n >= MAX_PUBLISHED) return fail(409, `You can share ${MAX_PUBLISHED} builds at most. Stop sharing one first.`);
      for (let i = 0; i < 5 && !row; i++) {
        row = ((await sql`
          INSERT INTO builds (id, owner_id, uid, class, name, code, talent, spec, spells)
          VALUES (${newPublicId()}, ${u.id}, ${uid}, ${v.build.cls}, ${v.build.name}, ${v.code}, ${v.talent}, ${spec}, ${spells})
          ON CONFLICT DO NOTHING RETURNING id`) as { id: string }[])[0];
      }
      if (!row) return fail(503, "Try again.");
    }
    revalidatePath(`/b/${row.id}`);
    return json({ id: row.id });
  } catch { return fail(500, "Server error"); }
}
