import { currentUser, fail, json } from "@/server/auth";

export async function GET() {
  try {
    const u = await currentUser();
    return u ? json({ id: String(u.id), name: u.name, tag: u.tag }) : fail(401, "Not signed in");
  } catch { return fail(500, "Server error"); }
}
