import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/server/auth";
import { isOldRow } from "@/lib";
import Profile from "./Profile";

export const dynamic = "force-dynamic"; // same reason as /b/[id]: no ISR (KV writes)

type Row = { id: string; name: string; class: string; spec: string | null; created_at: string; updated_at: string; talent: string; rating_sum: number; rating_count: number; views: number };

const load = async (name: string, tag: string) => {
  const sql = db();
  const u = ((await sql`SELECT id, name, tag FROM users WHERE name_lower = ${name.toLowerCase()} AND tag = ${tag}`) as { id: number; name: string; tag: string }[])[0];
  if (!u) return null;
  const rows = (await sql`
    SELECT id, name, class, spec, created_at, updated_at, talent, rating_sum, rating_count, views FROM builds
    WHERE owner_id = ${u.id} AND NOT hidden ORDER BY created_at DESC, id LIMIT 30`) as Row[];
  return { user: u, rows };
};

export async function generateMetadata({ params }: { params: Promise<{ name: string; tag: string }> }): Promise<Metadata> {
  const p = await params;
  return { title: `${decodeURIComponent(p.name)}#${p.tag} - public builds` };
}

export default async function Page({ params }: { params: Promise<{ name: string; tag: string }> }) {
  const p = await params;
  const d = await load(decodeURIComponent(p.name), p.tag);
  if (!d) notFound();
  const items = d.rows.map((r) => ({
    id: r.id, name: r.name, class: r.class, spec: r.spec, at: r.created_at,
    avg: r.rating_count ? r.rating_sum / r.rating_count : 0, count: r.rating_count, views: r.views, old: isOldRow(r.class, r.talent, r.updated_at),
  }));
  return <Profile owner={`${d.user.name}#${d.user.tag}`} items={items} />;
}
