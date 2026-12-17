import { currentUser, db, fail, json } from "@/server/auth";

export async function GET() {
  try {
    const u = await currentUser();
    if (!u) return fail(401, "Not signed in");
    const rows = (await db()`
      SELECT id, uid, name, class, updated_at, code, talent FROM builds WHERE owner_id = ${u.id} ORDER BY created_at DESC`) as
      { id: string; uid: string | null; code: string; talent: string; name: string; class: string; updated_at: string }[];
    return json({ owner: String(u.id), items: rows });
  } catch { return fail(500, "Server error"); }
}
