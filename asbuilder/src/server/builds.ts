import { randomInt } from "node:crypto";
import { exportBuild, importBuild } from "@/codec";
import { MAX_TALENT_POINTS, OLD_IMPORT_ERROR, TALENTS, info, staleTalentKeys, addState, packRanks, parseOrder, parsePath, parseRanks, treeLayout, treeSlug, type Build } from "@/lib";

export const MAX_PUBLISHED = 30;
export const MAX_BODY = 20 * 1024;
export const PAGE_SIZE = 36;

const ID_ALPHA = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
export const newPublicId = () => Array.from({ length: 10 }, () => ID_ALPHA[randomInt(ID_ALPHA.length)]).join("");
export const ID_RE = /^[A-Za-z0-9]{10}$/;

// Uses the same decoder and talent rules as the editor. Returns the canonical (re-exported) code,
// the cleaned talent text and the decoded build, or an error message for a 400.
export function validateBuild(code: unknown, talent: unknown): { build: Build; code: string; talent: string } | { error: string } {
  if (typeof code !== "string" || typeof talent !== "string" || talent.length > 4000) return { error: "Bad request." };
  const r = importBuild(code);
  if ("error" in r) return { error: r.error };
  const build = r.build;
  build.name = build.name.trim().slice(0, 60);
  // empty/unnamed builds were flooding the gallery
  if (!build.name || /^new build( \(copy\))*$/i.test(build.name)) return { error: "Give your build a name before sharing it." };

  let ranks: Record<string, number> = {};
  if (talent) {
    try {
      const o = JSON.parse(talent);
      if (!o || typeof o !== "object" || Array.isArray(o)) return { error: "Invalid talent data." };
      ranks = o;
    } catch { return { error: "Invalid talent data." }; }
  }
  if (staleTalentKeys(build.cls, parseRanks(talent)).length) return { error: OLD_IMPORT_ERROR }; // reworked class: old talents are not in the tree any more
  const layouts = (TALENTS[build.cls] ?? []).map((t) => treeLayout(build.cls, t.name)).filter((l): l is NonNullable<typeof l> => !!l);
  const clean: Record<string, number> = {};
  let total = 0;
  for (const l of layouts) {
    const own: Record<string, number> = {};
    for (const c of l.cells) {
      const v = ranks[c.key];
      if (v === undefined || v === 0) continue;
      if (!Number.isInteger(v) || v < 0 || v > c.max) return { error: "Invalid talent data." };
      own[c.key] = v;
    }
    // keys of other classes (class changed in the editor) are dropped; the rest must obey the talent rules
    if (l.cells.some((c) => own[c.key] && !addState(l, own, c.key).unlocked)) return { error: "Talent points break the talent rules." };
    Object.assign(clean, own);
    total += Object.values(own).reduce((n, v) => n + v, 0);
  }
  if (total > MAX_TALENT_POINTS) return { error: "Too many talent points." };
  build.talent = packRanks(clean, parseOrder(talent), parsePath(talent));
  if (!total && build.stages.every((s) => !s.picks.length)) return { error: "This build is empty. Add some spells, items or talents before sharing it." };
  return { build, code: exportBuild(build), talent: build.talent };
}

// Talent tree (slug) holding the most points; ties go to the first tree in game order; null with no points.
// Used by publish and by scripts/backfill-spec.ts.
export function specOf(cls: string, talent: string): string | null {
  const ranks = parseRanks(talent);
  let best: string | null = null, top = 0;
  for (const t of TALENTS[cls] ?? []) {
    const l = treeLayout(cls, t.name);
    const pts = (l?.cells ?? []).reduce((n, c) => n + (ranks[c.key] > 0 ? ranks[c.key] : 0), 0);
    if (pts > top) { top = pts; best = treeSlug(t.name); }
  }
  return best;
}

// ',a,b,' : every non-banished spell used in any stage (gallery spell filter matches ',key,' with instr).
export const spellsCol = (b: Build): string => {
  const keys = new Set<string>();
  for (const st of b.stages) for (const p of st.picks) if (p.t === "spell" && !p.ban && info(b.cls, p)) keys.add(p.k);
  return keys.size ? "," + [...keys].join(",") + "," : "";
};
export const MAX_SPELL_FILTER = 6;

// Spec slugs allowed for a class (whitelist for the gallery filter).
export const specsOf = (cls: string) => (TALENTS[cls] ?? []).map((t) => treeSlug(t.name));
