import { revalidatePath } from "next/cache";
import { db, fail, json } from "@/server/auth";
import { audit, guard } from "@/server/admin";

// Deletes the account; sessions, recovery code, builds and ratings go with it (ON DELETE CASCADE).
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard(req, true); if (g) return g;
  try {
    const { id } = await params;
    if (!/^\d{1,15}$/.test(id)) return fail(404, "Not found");
    const sql = db();
    const ids = (await sql`SELECT id FROM builds WHERE owner_id = ${id}`) as { id: string }[];
    const rows = (await sql`DELETE FROM users WHERE id = ${id} RETURNING id`) as { id: string }[];
    if (!rows.length) return fail(404, "Not found");
    for (const b of ids) revalidatePath(`/b/${b.id}`);
    await audit(req, "user_delete", `${id} (${ids.length} builds)`);
    return json({ ok: true });
  } catch { return fail(500, "Server error"); }
}
