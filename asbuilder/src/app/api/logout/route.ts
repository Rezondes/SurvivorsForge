import { COOKIE, currentUser, clearCookie, db, fail, json, sameOrigin, sha } from "@/server/auth";
import { cookies } from "next/headers";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail(403, "Forbidden");
  try {
    const u = await currentUser();
    if (u && req.headers.get("x-asb-owner") !== String(u.id)) return fail(409, "Account changed. Reload the page.");
    const t = (await cookies()).get(COOKIE)?.value;
    if (t) await db()`DELETE FROM sessions WHERE token_hash = ${sha(t)}`;
    await clearCookie();
    return json({ ok: true });
  } catch { return fail(500, "Server error"); }
}
