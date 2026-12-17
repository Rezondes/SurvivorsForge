import { db, fail, json, limited, readBody, sameOrigin } from "@/server/auth";
import { adminEnabled, audit, clearAdminCookie, isAdmin, keyOk, setAdminCookie } from "@/server/admin";

export async function GET() {
  return json({ admin: await isAdmin() });
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail(403, "Forbidden");
  try {
    db(); // limited() needs the DB
    // per IP, plus one counter for everybody: rotating IPv6 addresses must not give unlimited guesses
    if ((await limited(req, "adminlogin", 8)) || (await limited(req, "adminlogin", 60, true))) { await audit(req, "login_blocked"); return fail(429, "Too many attempts. Try again later."); }
    const body = await readBody(req, 400);
    if (!keyOk(body?.key)) {
      await audit(req, adminEnabled() ? "login_fail" : "login_off");
      await new Promise((r) => setTimeout(r, 800)); // slows guessing a little; same answer whether the panel is on or off
      return fail(401, "Wrong key.");
    }
    await setAdminCookie();
    await audit(req, "login_ok");
    return json({ ok: true });
  } catch { return fail(500, "Server error"); }
}

export async function DELETE(req: Request) {
  if (!sameOrigin(req)) return fail(403, "Forbidden");
  await clearAdminCookie();
  return json({ ok: true });
}
