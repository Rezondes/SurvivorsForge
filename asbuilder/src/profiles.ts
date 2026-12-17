import { CLASSES, newBuild, renamePick, type Build } from "@/lib";
import { exportBuild, importBuild } from "@/codec";
import { type Store } from "@/merge";

export type Profile = Store & { cloudVersion?: number };
export type Publication = { id: string; uid: string | null; code: string; talent: string };
export type Backup = { owner: string; version: number; profile: Store | null };
export const profileKey = (owner?: string) => "asb.profile.v1." + (owner ?? "guest");

export function readProfile(value: unknown): Profile {
  const p = value as Profile;
  if (!p || !Array.isArray(p.builds)) throw Error("Invalid profile");
  const ids = new Set<string>();
  const builds = p.builds.map(b => {
    if (!b || typeof b.id !== "string" || !/^[\w-]{1,40}$/.test(b.id) || b.id in Object.prototype ||
        ids.has(b.id) || typeof b.name !== "string" || !CLASSES.some(c => c.key === b.cls) ||
        !Array.isArray(b.stages) || b.stages.length !== 4 || (b.talent != null && typeof b.talent !== "string") ||
        (b.link != null && typeof b.link !== "string") || (b.armory && (!Array.isArray(b.armory.picks) || !Array.isArray(b.armory.weapons)))) {
      throw Error("Invalid build");
    }
    ids.add(b.id);
    return { ...b, rev: b.rev ?? 1, talent: b.talent ?? "", fill: b.fill ?? true, link: b.link ?? "",
      stages: b.stages.map(s => ({ ...s, stats: s.stats ?? {}, picks: s.picks.map(p => renamePick(b.cls, p)) })) };
  });
  return { builds, tomb: p.tomb ?? {}, sync: p.sync ?? {}, cloudVersion: p.cloudVersion ?? 0 };
}

// A different record with the same UID is retained as a separate, unpublished copy.
export function hydrate(local: Profile, rows: Publication[], backup: Backup) {
  const builds: Build[] = local.builds.map(b => ({ ...b, shared: false }));
  const pubs: Record<string, string> = Object.create(null);
  const tomb = { ...local.tomb }, sync = { ...local.sync };
  let conflicts = 0, skipped = 0;
  if (backup.profile && backup.version > (local.cloudVersion ?? 0)) {
    const remote = readProfile(backup.profile);
    for (const b of remote.builds) {
      const prev = builds.find(x => x.id === b.id);
      if (prev) {
        const content = (v: Build) => JSON.stringify({ ...v, shared: false, rev: 0 });
        if (content(prev) !== content(b)) {
          builds.push({ ...b, id: newBuild(b.cls).id, shared: false });
          conflicts++;
        }
      } else if (!Object.hasOwn(tomb, b.id)) {
        builds.push({ ...b, shared: false });
        if (remote.sync[b.id]) sync[b.id] = remote.sync[b.id];
      }
    }
    for (const [id, rev] of Object.entries(remote.tomb)) {
      if (!builds.some(b => b.id === id)) tomb[id] = Math.max(tomb[id] ?? 0, rev);
    }
  }
  for (const row of rows) {
    const uid = row.uid ?? "legacy_" + row.id;
    const parsed = importBuild(row.code);
    if ("error" in parsed || parsed.skipped || uid in Object.prototype) { skipped++; continue; }
    const published = { ...parsed.build, id: uid, talent: row.talent, shared: true };
    const prev = builds.find(b => b.id === uid);
    if (prev) {
      if (exportBuild(prev) !== exportBuild(published) || prev.talent !== published.talent) {
        builds.push({ ...prev, id: newBuild(prev.cls).id, shared: false });
        Object.assign(prev, published);
        delete sync[uid];
        conflicts++;
      }
      prev.shared = true;
    } else builds.push(published);
    delete tomb[uid];
    pubs[uid] = row.id;
  }
  return { builds, sync, tomb, pubs, conflicts, skipped };
}

