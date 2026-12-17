// Profile merge: the builds on the site with a profile code from the game.
// Three-way compare: `sync[id]` = digest of the build's last state both sides agreed on
// (written when a code is copied or pasted). If both sides moved away from sync, it is a conflict and the user is asked.
import { bodyCode, type ProfileEntry } from "@/codec";
import { info, newBuild, type Build } from "@/lib";

export type Store = { builds: Build[]; sync: Record<string, string>; tomb: Record<string, number> };

export function fingerprint(b: Build): string {
  const s = bodyCode(b) + "\u0000" + b.talent;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16);
}

export type Kind = "new" | "updated" | "conflict" | "deleted" | "delconflict" | "restore";
export type Choice = "add" | "take" | "keep" | "site" | "game" | "both" | "delete" | "restore" | "skip";
export type Item = { id: string; kind: Kind; entry: ProfileEntry; local?: Build; choice?: Choice; options: Choice[]; note?: string };

// only rows the user must look at or that will change are returned; equal ones pass silently
export function plan(store: Store, entries: ProfileEntry[]): { items: Item[]; same: number; siteNewer: number } {
  const items: Item[] = [];
  let same = 0, siteNewer = 0;
  for (const e of entries) {
    const local = store.builds.find((b) => b.id === e.id);
    const s = store.sync[e.id];
    if (e.deleted) {
      if (!local) continue;
      if (s && fingerprint(local) === s) items.push({ id: e.id, kind: "deleted", entry: e, local, choice: "delete", options: ["delete", "keep"] });
      else items.push({ id: e.id, kind: "delconflict", entry: e, local, options: ["keep", "delete"], note: "Deleted in the game, but you changed it here." });
      continue;
    }
    const hi = fingerprint(e.build!);
    if (!local) {
      if (e.id in store.tomb) {
        if (s && hi === s) continue; // unchanged in the game, deleted on the site: stays deleted
        items.push({ id: e.id, kind: "restore", entry: e, choice: "skip", options: ["skip", "restore"], note: "You deleted it here, but it changed in the game." });
      } else items.push({ id: e.id, kind: "new", entry: e, choice: "add", options: ["add", "skip"] });
      continue;
    }
    const hl = fingerprint(local);
    if (hi === hl) { same++; continue; }
    if (s && hl === s) items.push({ id: e.id, kind: "updated", entry: e, local, choice: "take", options: ["take", "keep"] });
    else if (s && hi === s) siteNewer++;
    else items.push({ id: e.id, kind: "conflict", entry: e, local, options: ["site", "game", "both"] });
  }
  return { items, same, siteNewer };
}

export const ready = (items: Item[]) => items.every((i) => i.choice);

export function apply(store: Store, items: Item[], allEntries: ProfileEntry[]): Store {
  const builds = store.builds.map((b) => structuredClone(b));
  const sync = { ...store.sync };
  const tomb = { ...store.tomb };
  const put = (b: Build) => { const at = builds.findIndex((x) => x.id === b.id); if (at >= 0) builds[at] = b; else builds.push(b); };
  const drop = (id: string, rev: number) => { const i = builds.findIndex((b) => b.id === id); if (i >= 0) builds.splice(i, 1); tomb[id] = rev; delete sync[id]; };
  for (const e of allEntries) if (!e.deleted && e.build) { // equal ones: note the shared state
    const l = builds.find((b) => b.id === e.id);
    if (l && fingerprint(l) === fingerprint(e.build)) sync[e.id] = fingerprint(l);
  }
  for (const it of items) {
    const e = it.entry, g = e.build, l = builds.find((b) => b.id === it.id);
    const bump = (b: Build) => { b.rev = Math.max(b.rev, e.rev) + 1; };
    switch (it.choice) {
      case "add":
      case "restore": put(g!); delete tomb[it.id]; sync[it.id] = fingerprint(g!); break;
      case "take": put({ ...g!, id: it.id }); sync[it.id] = fingerprint(g!); break;
      case "game": { const b = { ...g!, id: it.id }; bump(b); put(b); sync[it.id] = fingerprint(g!); break; }
      case "site": if (l) { bump(l); sync[it.id] = fingerprint(g!); } break;
      case "both": {
        if (l) { bump(l); sync[it.id] = fingerprint(g!); }
        const c = newBuild(g!.cls); // the game's version also arrives as a new build
        builds.push({ ...g!, id: c.id, rev: 1, name: g!.name + " (game)" });
        break;
      }
      case "keep": if (l && it.kind === "delconflict") { bump(l); delete sync[it.id]; } break;
      case "delete": drop(it.id, e.rev); break;
      default: break; // skip
    }
  }
  return { builds, sync, tomb };
}

// list the differences between two builds in short sentences
export function diffBuilds(a: Build, b: Build): string[] {
  const out: string[] = [];
  if (a.name !== b.name) out.push(`Name: "${a.name}" / "${b.name}"`);
  if (a.cls !== b.cls) out.push(`Class: ${a.cls} / ${b.cls}`);
  if (a.link !== b.link) out.push("Image link");
  if (a.fill !== b.fill) out.push("Fill empty slots");
  if (a.talent !== b.talent) out.push("Talents");
  a.stages.forEach((s, i) => {
    const t = b.stages[i];
    if (!t) return;
    const key = (st: typeof s) => st.picks.filter((p) => info(a.cls, p)).map((p) => `${p.t}:${p.k}:${p.r}:${p.r2 ?? 0}:${p.ban ? 1 : 0}${p.alt ? 1 : 0}`).join(",");
    const bits: string[] = [];
    if (s.name !== t.name) bits.push("name");
    if (key(s) !== key(t)) bits.push(`picks (${s.picks.length} / ${t.picks.length})`);
    if (s.note !== t.note) bits.push("notes");
    if (JSON.stringify(s.stats) !== JSON.stringify(t.stats)) bits.push("stats");
    if (bits.length) out.push(`${s.name}: ${bits.join(", ")}`);
  });
  return out;
}
