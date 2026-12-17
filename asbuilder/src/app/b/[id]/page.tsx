import { cache } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { importBuild } from "@/codec";
import { currentUser, db } from "@/server/auth";
import { ID_RE } from "@/server/builds";
import { CLASSES, info, isOldBuild, isOldRow, picksOf } from "@/lib";
import View from "./View";
import { profileHref } from "@/lib";

export const dynamic = "force-dynamic"; // ISR wrote every build page to KV each minute (KV write quota); D1 read per view is cheap

type Row = { owner_id: string; name: string; class: string; code: string; talent: string; rating_sum: number; rating_count: number; views: number; created_at: string; updated_at: string; owner: string; tag: string };

const load = cache(async (id: string) => {
  if (!ID_RE.test(id)) return null;
  const rows = (await db()`
    SELECT b.owner_id, b.name, b.class, b.code, b.talent, b.rating_sum, b.rating_count, b.views, b.created_at, b.updated_at, u.name AS owner, u.tag
    FROM builds b JOIN users u ON u.id = b.owner_id WHERE b.id = ${id} AND NOT b.hidden`) as Row[];
  const r = rows[0];
  if (!r) return null;
  const res = importBuild(r.code);
  if ("error" in res) return null;
  return { row: r, build: { ...res.build, talent: r.talent } };
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const d = await load((await params).id);
  if (!d) return { title: "Build not found" };
  const cls = CLASSES.find((c) => c.key === d.build.cls)?.name ?? "";
  const spells = picksOf(d.build.stages[d.build.stages.length - 1].picks, "spell", d.build.cls).filter((p) => !p.ban).map((p) => info(d.build.cls, p)?.name).filter(Boolean);
  return {
    title: `${d.row.name} - ${cls} build`,
    description: `${cls} build by ${d.row.owner}#${d.row.tag}.${spells.length ? ` Spells: ${spells.join(", ")}.` : ""}`.slice(0, 300),
  };
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const d = await load((await params).id);
  if (!d) notFound();
  const id = (await params).id;
  const u = await currentUser();
  const mine = u ? ((await db()`SELECT stars FROM ratings WHERE build_id = ${id} AND user_id = ${u.id}`) as { stars: number }[])[0]?.stars ?? null : null;
  return <View id={id} signedIn={!!u} own={!!u && String(u.id) === String(d.row.owner_id)} mine={mine} avg={d.row.rating_count ? d.row.rating_sum / d.row.rating_count : 0} count={d.row.rating_count} views={d.row.views} build={d.build} code={d.row.code} owner={`${d.row.owner}#${d.row.tag}`} ownerHref={profileHref(d.row.owner, d.row.tag)}old={isOldBuild(d.build) || isOldRow(d.build.cls, d.row.talent, d.row.updated_at)} date={new Date(d.row.created_at).toISOString().slice(0, 10)} />;
}
