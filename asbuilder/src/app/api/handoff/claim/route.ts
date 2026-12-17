import { createPublicKey, verify } from "node:crypto";
import { cookies } from "next/headers";
import { currentUser, db, fail, json, limited, readBody, readOnly, sameOrigin, sha, startSession } from "@/server/auth";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail(403, "Forbidden");
  const ro = readOnly(); if (ro) return ro;
  const key = process.env.ASB_TRANSFER_PUBLIC_KEY;
  if (!key || !process.env.NEXT_PUBLIC_TRANSFER_ORIGIN) return fail(503, "Transfers are disabled.");
  const denied = () => fail(403, "Invalid or expired transfer. Please retry.");
  const jar = await cookies();
  const challenge = jar.get("asb_transfer")?.value;
  if (!challenge || !/^[a-f0-9]{64}$/.test(challenge)) return denied();
  try {
    if (await limited(req, "legacy-claim", 30)) return fail(429, "Too many attempts.");
    const body = await readBody(req);
    const data = body?.data, sig = body?.sig;
    if (typeof data !== "string" || typeof sig !== "string") return denied();
    const publicKey = createPublicKey({ key: Buffer.from(key, "base64"), format: "der", type: "spki" });
    if (!verify(null, Buffer.from(data), publicKey, Buffer.from(sig, "base64"))) return denied();
    const p = JSON.parse(data);
    const now = Date.now();
    if (p.challenge !== challenge || p.aud !== new URL(req.headers.get("origin")!).origin ||
        p.iss !== process.env.NEXT_PUBLIC_TRANSFER_ORIGIN || !Number.isSafeInteger(p.exp) ||
        p.exp <= now || p.exp > now + 125000 || !Number.isSafeInteger(p.id)) return denied();
    const u = await currentUser();
    if (u && String(u.id) !== String(p.id)) return fail(409, "Sign out of your other ASBuilder account first.");
    // Match the imported row, never a recycled display name. Spend a proof only once.
    const sql = db();
    const [used] = await sql`
      INSERT INTO handoff (token_hash, user_id, expires_at)
      SELECT ${sha(challenge)}, id, ${new Date(p.exp).toISOString()} FROM users
      WHERE id=${p.id} AND name=${p.name} AND tag=${p.tag} AND created_at=${p.created_at}
      ON CONFLICT (token_hash) DO NOTHING RETURNING user_id`;
    if (!used) return denied();
    if (!u) await startSession(p.id);
    jar.set("asb_transfer", "", { path: "/asbuilder/api/handoff", maxAge: 0 });
    return json({ id: String(p.id), name: p.name, tag: p.tag });
  } catch { return fail(503, "Transfer unavailable. Your originals are unchanged."); }
}
