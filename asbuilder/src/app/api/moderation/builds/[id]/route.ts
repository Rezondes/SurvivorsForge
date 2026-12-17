import { revalidatePath } from "next/cache";
import { db, fail, json, readBody } from "@/server/auth";
import { audit, guard } from "@/server/admin";
import { ID_RE } from "@/server/builds";

// { action: "hide" | "unhide" | "feature" | "unfeature" | "delete" }. Feature = pinned on top of gallery page 1. Hide keeps the row (owner still has it, admin can bring it back); delete removes it for good.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard(req, true); if (g) return g;
  try {
    const { id } = await params;
    if (!ID_RE.test(id)) return fail(404, "Not found");
    const action = (await readBody(req, 200))?.action;
    const sql = db();
    const rows = (action === "delete"
      ? await sql`DELETE FROM builds WHERE id = ${id} RETURNING id`
      : action === "hide" || action === "unhide"
        ? await sql`UPDATE builds SET hidden = ${action === "hide"} WHERE id = ${id} RETURNING id`
        : action === "feature" || action === "unfeature"
          ? await sql`UPDATE builds SET featured = ${action === "feature"} WHERE id = ${id} AND NOT hidden RETURNING id`
        : null) as { id: string }[] | null;
    if (!rows) return fail(400, "Bad request");
    if (!rows.length) return fail(404, "Not found");
    revalidatePath(`/b/${id}`);
    await audit(req, `build_${action}`, id);
    return json({ ok: true });
  } catch { return fail(500, "Server error"); }
}
