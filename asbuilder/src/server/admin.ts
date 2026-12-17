import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { clientIp, db, fail, ipHash, sameOrigin, sha } from "@/server/auth";

// __Host- prefix (https only, no Domain, path "/") stops other subdomains from planting the cookie.
const PROD = process.env.NODE_ENV === "production";
export const ADMIN_COOKIE = (PROD ? "__Host-" : "") + "asb_a";
const TTL = 12 * 3600;
export const MIN_KEY = 16;

const key = () => process.env.ADMIN_KEY ?? "";
export const adminEnabled = () => key().length >= MIN_KEY; // a short key is treated as "off", never accepted
const mac = (exp: number) => createHmac("sha256", key()).update("admin:" + exp).digest("hex");
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export const keyOk = (k: unknown) => adminEnabled() && typeof k === "string" && k.length <= 200 && same(sha(k), sha(key()));

const opts = { httpOnly: true, secure: PROD, sameSite: "strict" as const, path: "/" };

export async function setAdminCookie() {
  const exp = Math.floor(Date.now() / 1000) + TTL;
  (await cookies()).set(ADMIN_COOKIE, `${exp}.${mac(exp)}`, { ...opts, maxAge: TTL });
}

// The cookie is stateless, so logout records its signature in `rate` (window = its expiry hour, so the usual cleanup drops it later).
const revokedKey = (sig: string) => "adminrevoked:" + sig;

export async function clearAdminCookie() {
  const jar = await cookies();
  const [exp, sig] = (jar.get(ADMIN_COOKIE)?.value ?? "").split(".");
  if (/^\d{1,12}$/.test(exp ?? "") && sig && same(sig, mac(Number(exp)))) {
    try { await db()`INSERT OR IGNORE INTO rate (key, window_start, count) VALUES (${revokedKey(sig)}, ${Math.floor(Number(exp) / 3600)}, 1)`; } catch {}
  }
  jar.set(ADMIN_COOKIE, "", { ...opts, maxAge: 0 });
}

export async function isAdmin() {
  if (!adminEnabled()) return false;
  const v = (await cookies()).get(ADMIN_COOKIE)?.value ?? "";
  const [exp, sig] = v.split(".");
  if (!(/^\d{1,12}$/.test(exp ?? "") && Number(exp) > Date.now() / 1000 && !!sig && same(sig, mac(Number(exp))))) return false;
  try { return !((await db()`SELECT 1 AS x FROM rate WHERE key = ${revokedKey(sig)} LIMIT 1`) as unknown[]).length; } catch { return false; }
}

// Every admin endpoint starts with this: returns an error response or null. Writes also need our own origin.
export async function guard(req: Request, write = false) {
  if (write && !sameOrigin(req)) return fail(403, "Forbidden");
  return (await isAdmin()) ? null : fail(401, "Not signed in");
}

// One row per notable admin event; never throws (a broken log must not block a moderation action).
export async function audit(req: Request, action: string, detail = "") {
  try {
    const ip = clientIp(req) || "?";
    await db()`INSERT INTO admin_log (action, detail, ip) VALUES (${action}, ${detail.slice(0, 200)}, ${ipHash(ip).slice(0, 12)})`;
    if (Math.random() < 0.02) await db()`DELETE FROM admin_log WHERE at < utc_now(interval '-180 days')`;
  } catch {}
}
