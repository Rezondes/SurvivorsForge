import { currentUser, db, fail, json, limited, readBody, readOnly, sameOrigin } from "@/server/auth";
import { readProfile } from "@/profiles";

export async function GET() {
  try {
    const u = await currentUser();
    if (!u) return fail(401, "Not signed in");
    const [row] = await db()`SELECT version, profile FROM private_profiles WHERE user_id = ${u.id}`;
    return json({ owner: String(u.id), version: row?.version ?? 0, profile: row ? JSON.parse(String(row.profile)) : null });
  } catch { return fail(500, "Failed to load backup"); }
}

export async function PUT(req: Request) {
  if (!sameOrigin(req)) return fail(403, "Forbidden");
  const ro = readOnly(); if (ro) return ro;
  try {
    const u = await currentUser();
    if (!u) return fail(401, "Not signed in");
    if (req.headers.get("x-asb-owner") !== String(u.id)) return fail(409, "Account changed");
    if (await limited(req, "backup", 60)) return fail(429, "Too many requests");
    const data = await readBody(req, 2_000_000);
    const v = Number(data?.version);
    if (!data || !Number.isSafeInteger(v) || v < 0) return fail(400, "Invalid version");
    let profile: string;
    try { profile = JSON.stringify(readProfile(data.profile)); }
    catch { return fail(400, "Invalid profile"); }
    const sql = db();
    const [saved] = v === 0
      ? await sql`INSERT INTO private_profiles (user_id,profile) VALUES (${u.id},${profile}) ON CONFLICT (user_id) DO NOTHING RETURNING version`
      : await sql`UPDATE private_profiles SET version=version+1, profile=${profile} WHERE user_id=${u.id} AND version=${v} RETURNING version`;
    return saved ? json({ version: saved.version }) : fail(409, "Backup changed. Reload to merge before saving.");
  } catch { return fail(500, "Failed to save backup"); }
}

