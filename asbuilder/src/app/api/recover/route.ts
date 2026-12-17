import { db, fail, hashCode, json, limited, readBody, readOnly, sameOrigin, startSession } from "@/server/auth";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail(403, "Forbidden");
  const ro = readOnly(); if (ro) return ro;
  try {
    const body = await readBody(req);
    const code = body && typeof body.code === "string" ? body.code : "";
    if (code.length < 16 || code.length > 40) return fail(400, "That code doesn't look right.");
    if (await limited(req, "recover", 10)) return fail(429, "Too many attempts. Try again later.");
    const rows = (await db()`
      SELECT u.id, u.name, u.tag FROM recovery r JOIN users u ON u.id = r.user_id
      WHERE r.code_hash = ${hashCode(code)}`) as { id: string; name: string; tag: string }[];
    if (!rows[0]) return fail(404, "Wrong recovery code.");
    await startSession(rows[0].id);
    return json({ id: String(rows[0].id), name: rows[0].name, tag: rows[0].tag });
  } catch { return fail(500, "Server error"); }
}
