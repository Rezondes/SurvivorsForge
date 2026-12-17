import { createHash, createHmac, randomBytes, randomInt } from "node:crypto";
import { cookies } from "next/headers";
import { postgres } from "./postgres";

export const COOKIE = "asb_s";
const YEAR = 365 * 24 * 3600;

export const db = postgres;

export const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
export const fail = (status: number, error: string) => json({ error }, status);

// Mutating requests must come from our own origin.
export function sameOrigin(req: Request) {
  try {
    const o = req.headers.get("origin");
    return !!o && new URL(o).host === req.headers.get("host");
  } catch { return false; }
}

// Reads a small JSON object body (<= max bytes, default 2 KB); returns null if too big or malformed.
export async function readBody(req: Request, max = 2048): Promise<Record<string, unknown> | null> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > max) return null;
  try {
    // read the stream with a byte cap: a chunked body has no content-length to check up front
    const reader = req.body?.getReader();
    if (!reader) return null;
    const chunks: Uint8Array[] = [];
    let n = 0;
    for (let c = await reader.read(); !c.done; c = await reader.read()) {
      n += c.value.length;
      if (n > max * 4) { await reader.cancel(); return null; } // UTF-8 is at most 4 bytes per char
      chunks.push(c.value);
    }
    const text = new TextDecoder().decode(Buffer.concat(chunks));
    if (text.length > max) return null;
    const v = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch { return null; }
}

// Forge's Caddy resolves the visitor (CF-Connecting-IP from trusted proxies only) and overwrites X-Forwarded-For with it.
// Never read CF-Connecting-IP here: anyone reaching the origin directly could set it.
export const clientIp = (req: Request) =>
  (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();

// Keyed hash of an IP: a plain SHA-256 of an IPv4 address is reversed by trying all 2^32 of them.
// The key lives only in this process, so stored hashes cannot be tied to an IP after a restart.
// ponytail: rate counters start over on restart; a key in the env would keep them if that matters.
const ipKey = ((globalThis as typeof globalThis & { asbuilderIpKey?: Buffer }).asbuilderIpKey ??= randomBytes(32));
export const ipHash = (ip: string) => createHmac("sha256", ipKey).update(ip).digest("hex");

// Fixed-window counter in the DB. Key = action + keyed hash of the client IP (the IP itself is never stored).
export async function limited(req: Request, action: string, max: number, global = false) {
  const ip = global ? "all" : clientIp(req) || "?"; // global: one counter shared by every visitor
  const win = Math.floor(Date.now() / 3600000);
  const sql = db();
  const rows = (await sql`
    INSERT INTO rate (key, window_start, count) VALUES (${action + ":" + (global ? ip : ipHash(ip))}, ${win}, 1)
    ON CONFLICT (key, window_start) DO UPDATE SET count = rate.count + 1
    RETURNING count`) as { count: number }[];
  if (Math.random() < 0.02) await sql`DELETE FROM rate WHERE window_start < ${win - 24}`;
  return rows[0].count > max;
}

export async function startSession(userId: number | string) {
  const token = randomBytes(32).toString("base64url");
  await db()`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (${sha(token)}, ${userId}, utc_now(interval '1 year'))`;
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/asbuilder", maxAge: YEAR,
  });
}

export async function clearCookie() {
  (await cookies()).set(COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/asbuilder", maxAge: 0 });
}

export async function currentUser() {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token || token.length > 100) return null;
  const rows = (await db()`
    SELECT u.id, u.name, u.tag FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ${sha(token)} AND s.expires_at > utc_now()`) as { id: string; name: string; tag: string }[];
  return rows[0] ?? null;
}

// 16 chars from an unambiguous alphabet (80 bits), shown as XXXX-XXXX-XXXX-XXXX.
const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function newRecoveryCode() {
  const c = Array.from({ length: 16 }, () => ALPHA[randomInt(ALPHA.length)]).join("");
  return c.replace(/(.{4})(?=.)/g, "$1-");
}
export const hashCode = (code: string) => sha(code.toUpperCase().replace(/[^A-Z0-9]/g, ""));

export const NAME_RE = /^[\p{L}\p{N}_-]+(?: [\p{L}\p{N}_-]+)*$/u;
// Latin mixed with Cyrillic/Greek is how look-alike names ("Cаdoky" with a Cyrillic а) impersonate someone
export const mixedScript = (s: string) => /\p{Script=Latin}/u.test(s) && /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(s);
export const randomTag = () => String(randomInt(10000)).padStart(4, "0");

// READ_ONLY=1: every state-changing endpoint answers 503 before touching the DB (logout and account deletion stay open).
export const readOnly = () => (process.env.READ_ONLY === "1" ? fail(503, "read_only") : null);

// Cloudflare Turnstile: skipped entirely while TURNSTILE_SECRET is unset. Returns an error response or null.
export async function turnstile(req: Request, token: unknown) {
  const secret = process.env.TURNSTILE_SECRET;
  if (!secret) return null;
  if (typeof token !== "string" || !token || token.length > 2048) return fail(403, "Human check failed. Reload and try again.");
  try {
    const ip = clientIp(req);
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret, response: token, ...(ip ? { remoteip: ip } : {}) }),
      signal: AbortSignal.timeout(5000),
    });
    if (((await r.json()) as { success?: boolean }).success === true) return null;
  } catch {}
  return fail(403, "Human check failed. Reload and try again.");
}
