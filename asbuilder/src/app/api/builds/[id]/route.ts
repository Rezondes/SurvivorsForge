import { revalidatePath } from "next/cache";
import { currentUser, db, fail, json, readOnly, sameOrigin } from "@/server/auth";
import { ID_RE } from "@/server/builds";

// Unpublish: only the owner (checked in the query itself).
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return fail(403, "Forbidden");
  const ro = readOnly(); if (ro) return ro;
  try {
    const { id } = await params;
    if (!ID_RE.test(id)) return fail(404, "Not found");
    const u = await currentUser();
    if (!u) return fail(401, "Not signed in");
    if (req.headers.get("x-asb-owner") !== String(u.id)) return fail(409, "Account changed. Reload the page.");
    const rows = (await db()`DELETE FROM builds WHERE id = ${id} AND owner_id = ${u.id} RETURNING id`) as { id: string }[];
    if (!rows.length) return fail(404, "Not found");
    revalidatePath(`/b/${id}`);
    return json({ ok: true });
  } catch { return fail(500, "Server error"); }
}
