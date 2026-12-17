import { NAME_RE, mixedScript, clearCookie, currentUser, db, fail, hashCode, json, limited, newRecoveryCode, randomTag, readBody, readOnly, sameOrigin, startSession, turnstile } from "@/server/auth";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail(403, "Forbidden");
  const ro = readOnly(); if (ro) return ro;
  try {
    const body = await readBody(req, 4096);
    if (!body) return fail(400, "Bad request");
    const name = typeof body.name === "string" ? body.name.normalize("NFC").trim() : "";
    if (name.length < 2 || name.length > 20 || !NAME_RE.test(name) || mixedScript(name)) {
      return fail(400, "Name must be 2-20 letters, numbers, spaces, _ or -.");
    }
    if (await limited(req, "account", 5)) return fail(429, "Too many attempts. Try again later.");
    const ts = await turnstile(req, body.ts); if (ts) return ts;
    const sql = db();
    let user: { id: string; tag: string } | undefined;
    for (let i = 0; i < 20 && !user; i++) {
      user = ((await sql`
        INSERT INTO users (name, tag, name_lower) VALUES (${name}, ${randomTag()}, ${name.toLowerCase()})
        ON CONFLICT DO NOTHING RETURNING id, tag`) as { id: string; tag: string }[])[0];
    }
    if (!user) return fail(503, "Try again.");
    try {
      const code = newRecoveryCode();
      await sql`INSERT INTO recovery (user_id, code_hash) VALUES (${user.id}, ${hashCode(code)})`;
      await startSession(user.id);
      return json({ id: String(user.id), name, tag: user.tag, recovery: code }, 201);
    } catch (e) {
      await sql`DELETE FROM users WHERE id = ${user.id}`;
      throw e;
    }
  } catch { return fail(500, "Server error"); }
}

export async function DELETE(req: Request) {
  if (!sameOrigin(req)) return fail(403, "Forbidden");
  try {
    const u = await currentUser();
    if (!u) return fail(401, "Not signed in");
    if (req.headers.get("x-asb-owner") !== String(u.id)) return fail(409, "Account changed. Reload the page.");
    await db()`DELETE FROM users WHERE id = ${u.id}`;
    await clearCookie();
    return json({ ok: true });
  } catch { return fail(500, "Server error"); }
}
