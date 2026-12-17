import game from "@/data/game.json";
import sprite from "@/data/sprite.json";
import talentLayout from "@/data/talent-layout.json";

// Same model as Core.lua in the addon: a pick is { t, k, r (0 = max), r2, ban, alt }.
export type Kind = "spell" | "ring" | "trinket" | "amulet" | "legend";
export type Group = "spell" | "ring" | "trinket" | "amulet";
export type Pick = { t: Kind; k: string; r: number; r2?: number; ban?: boolean; alt?: boolean };
export type Stage = { name: string; picks: Pick[]; note: string; stats: Record<string, number> };
export type Armory = { picks: { set: number; pcs: 4 | 8 }[]; weapons: string[] }; // an 8-piece bonus alone, or up to two 4-piece bonuses from different sets; weapons by slot, "" = none
export type Build = { id: string; rev: number; name: string; cls: string; fill: boolean; link: string; talent: string; stages: Stage[]; shared?: boolean; armory?: Armory };

export type Item = {
  key: string; name: string; ic: number[] | null;
  stat?: string | string[]; rarity?: string; legend?: string; effects?: string[]; remakes?: string[];
  spell?: string; // legendary amulet: name of the spell it reworks
  spellIc?: number[] | null; // and its icon (small badge)
  texts?: string[]; // spell: the game's matching descriptions
  needs?: string[]; // talent: unmet requirements (red lines)
  rankText?: string; // talent: "Rank 0/3"
};

export const SPRITE = sprite;
// raise v= when the sprite changes: the file name is fixed and browsers keep the old one for 1 day
export const SPRITE_URL = "/asbuilder/icons.webp?v=0134";
export const CLASSES = game.classes;
export const STAGE_NAMES = ["Early Game", "Mid Game", "End Game", "Endless"];

export const GROUP: Record<Kind, Group> = { spell: "spell", ring: "ring", trinket: "trinket", amulet: "amulet", legend: "amulet" };
export const MAX: Record<Group, number> = { spell: 6, ring: 4, trinket: 4, amulet: 4 };
export const MAIN: Record<Group, number> = { spell: 6, ring: 2, trinket: 2, amulet: 1 };
export const ALTS: Record<Group, number> = { spell: 0, ring: 2, trinket: 2, amulet: 3 };
export const MAX_BAN = 3;

export const GROUPS: { group: Group; label: string }[] = [
  { group: "spell", label: "Spells" },
  { group: "ring", label: "Rings" },
  { group: "trinket", label: "Trinkets" },
  { group: "amulet", label: "Amulet" },
];

export const STAT_KEYS = ["dmg", "cd", "crit", "critdmg", "area", "speed", "armor", "lifesteal", "pickup", "luck", "gold"];
export const STAT_LABEL: Record<string, string> = {
  dmg: "Damage", cd: "Cooldowns", crit: "Crit Chance", critdmg: "Crit Damage", area: "Area", speed: "Speed",
  armor: "Armor / DR", lifesteal: "Lifesteal", pickup: "Pickup", luck: "Luck", gold: "Gold",
};
export const STAT_UNIT: Record<string, string> = { pickup: "yd" };

const spellsOf = (cls: string) => (game.spells as Record<string, Item[]>)[cls] ?? [];
const legendByName = (name?: string) => (game.legends as Item[]).find((l) => l.name === name);

// the "list" in the ASB2 code (for positions): spell and legendary amulet = the class's spells
export const spellKeysOf = (cls: string): string[] => spellsOf(cls).map((x) => x.key);
export function kindList(kind: Kind, cls: string): Item[] {
  if (kind === "ring") return game.rings as Item[];
  if (kind === "trinket") return game.trinkets as Item[];
  if (kind === "amulet") return game.amulets as Item[];
  return spellsOf(cls);
}

export function info(cls: string, p: Pick): Item | undefined {
  if (p.t === "legend") {
    // a legendary amulet belongs to one spell (addon format): a separate effect per spell
    const s = spellsOf(cls).find((x) => x.key === p.k);
    if (!s?.legend) return undefined; // the spell has no legendary amulet (any more)
    const l = legendByName(s.legend);
    return { key: s.key, name: s.legend ?? "", ic: l?.ic ?? null, rarity: "Legendary", spell: s.name, spellIc: s.ic, effects: s.effects };
  }
  return kindList(p.t, cls).find((i) => i.key === p.k);
}

// Palette tabs as in the addon: Spells, Rings, Trinkets, Amulet (ordinary amulets) and Legendary amulet
// (one per spell of the class, with the small icon of the spell it reworks). Legendary amulets the game has no
// icon for (not in the game yet) are not listed, but picks coming from a code are still read.
export type Tab = Group | "legend";
export const TABS: { tab: Tab; label: string }[] = [...GROUPS.map((g) => ({ tab: g.group as Tab, label: g.label })), { tab: "legend", label: "Legendary" }];

export function palette(tab: Tab, cls: string): { t: Kind; item: Item }[] {
  if (tab === "amulet") return (game.amulets as Item[]).map((item) => ({ t: "amulet" as Kind, item }));
  if (tab === "legend") {
    return spellsOf(cls)
      .filter((s) => s.legend && legendByName(s.legend)?.ic)
      .map((s) => ({ t: "legend" as Kind, item: info(cls, { t: "legend", k: s.key, r: 0 })! }));
  }
  return kindList(tab, cls).map((item) => ({ t: tab as Kind, item }));
}

export const statText = (i: Item) => (Array.isArray(i.stat) ? i.stat.join(", ") : i.stat ?? "").replace(/\{max\}/g, "").replace(/\{\w+\}/g, "X");

// if the amulet's second base stat has a number, a second target can be entered (addon: StatTemplate2)
export const hasSecondTarget = (i?: Item) => Array.isArray(i?.stat) && i.stat.length > 1 && /\d/.test(i.stat[1]);

export const num = (v: number) => (v === Math.floor(v) ? String(v) : v.toFixed(1));

// A build has ONE note. It lives in the first stage (the ASB2 code still carries a note per stage); notes older builds
// kept in other stages are ignored on display and dropped as soon as the note is saved again.
export const noteOf = (b: Build) => b.stages.find((s) => s.note.trim())?.note ?? "";
export const NOTE_MAX = 2000;
export const setNote = (b: Build, v: string) => { const n = Array.from(v).slice(0, NOTE_MAX).join(""); b.stages.forEach((s, i) => { s.note = i === 0 ? n : ""; }); };

export function newBuild(cls: string): Build {
  return {
    id: Math.random().toString(36).slice(2, 10),
    rev: 1,
    name: "New build",
    cls,
    fill: true,
    link: "",
    talent: "",
    stages: STAGE_NAMES.map((name) => ({ name, picks: [], note: "", stats: {} })),
  };
}

export const picksOf = (picks: Pick[], group: Group, cls: string) =>
  picks.filter((p) => GROUP[p.t] === group && ((group !== "spell" && p.t !== "legend") || !!info(cls, p)));
// banished spells keep one of the 6 spell slots (a banished spell counts toward the spell cap)
export const countGroup = (picks: Pick[], group: Group) => picks.filter((p) => GROUP[p.t] === group && (group === "spell" || !p.ban)).length;
export const countBans = (picks: Pick[]) => picks.filter((p) => p.ban).length;
export const countAlts = (picks: Pick[], group: Group) => picks.filter((p) => p.alt && GROUP[p.t] === group).length;

// addon: AB.Fit. Whether one more pick fits; when the main slots are full it becomes an alternative.
export function fit(picks: Pick[], p: Pick): boolean {
  if (p.ban) return countBans(picks) < MAX_BAN;
  const g = GROUP[p.t];
  if (countGroup(picks, g) >= MAX[g]) return false;
  const alts = countAlts(picks, g);
  if (p.alt && alts >= ALTS[g]) p.alt = undefined;
  if (!p.alt && countGroup(picks, g) - alts >= MAIN[g]) p.alt = true;
  return true;
}

// ---- talent trees: data from the game (game.json), layout from the template images (talent-layout.json)
export type Talent = { key: string; name: string; ic: number[] | null; desc: string; tier: string | null; req: string | null; sup?: string | null };
export type TalentTree = { name: string; list: Talent[] };
export type TreeCell = { key: string; x: number; y: number; max: number; row: number; col: number; v?: number; vs?: number[]; last?: string; v2?: number; v2s?: number[]; sup?: number; needs?: string[][]; excl?: string[] };
export type TreeLayout = { w: number; h: number; size: number; cells: TreeCell[]; lines: string[][] };
export const TALENTS = game.talents as Record<string, TalentTree[]>;
export const treeSlug = (tree: string) => tree.toLowerCase().replace(/\s+/g, "");
export const treeLayout = (cls: string, tree: string): TreeLayout | undefined =>
  (talentLayout as Record<string, Record<string, TreeLayout>>)[cls]?.[treeSlug(tree)];
// tree background: from the "Classic talent backgrounds" album (public/talents/<class>-<tree>.webp)
export const treeBg = (cls: string, tree: string) => `/asbuilder/talents/${cls}-${treeSlug(tree)}.webp`;

// build.talent: JSON { talentKey: rank, _o: [pick order] }. The addon does not read it and keeps it as is.
// _o: one key per point, in pick order (rank 3 = 3 times). Missing in older builds: fullOrder fills it in.
const ORDER_KEY = "_o", PATH_KEY = "_p"; // _p: the author turned on "Leveling path" (slider and road map show)
function parseTalent(s: string): Record<string, unknown> {
  try {
    const o = JSON.parse(s || "{}");
    return o && typeof o === "object" && !Array.isArray(o) ? o : {};
  } catch { return {}; }
}
export function parseRanks(s: string): Record<string, number> {
  const { [ORDER_KEY]: _o, [PATH_KEY]: _p, ...ranks } = parseTalent(s);
  return ranks as Record<string, number>;
}
export function parseOrder(s: string): string[] {
  const o = parseTalent(s)[ORDER_KEY];
  return Array.isArray(o) ? o.filter((k): k is string => typeof k === "string") : [];
}
export const parsePath = (s: string) => parseTalent(s)[PATH_KEY] === 1;
export const packRanks = (r: Record<string, number>, order: string[] = [], path = false) => {
  const clean = Object.fromEntries(Object.entries(r).filter(([, v]) => v > 0));
  if (!Object.keys(clean).length) return path ? JSON.stringify({ [PATH_KEY]: 1 }) : ""; // keep the Leveling path mark even without points
  const left = { ...clean }, o: string[] = [];
  for (const k of order) if (left[k] > 0) { left[k]--; o.push(k); } // at most rank times, no unknown keys
  return JSON.stringify({ ...clean, ...(o.length ? { [ORDER_KEY]: o } : {}), ...(path ? { [PATH_KEY]: 1 } : {}) });
};
// One key per point, in pick order: the saved order, then (those without a known order) tree and row order.
export function fullOrder(cls: string, ranks: Record<string, number>, order: string[]): string[] {
  const left = { ...ranks }, out: string[] = [];
  for (const k of order) if ((left[k] ?? 0) > 0) { left[k]--; out.push(k); }
  for (const t of TALENTS[cls] ?? []) {
    const l = treeLayout(cls, t.name);
    for (const c of [...(l?.cells ?? [])].sort((x, y) => x.row - y.row || x.col - y.col)) while ((left[c.key] ?? 0) > 0) { left[c.key]--; out.push(c.key); }
  }
  return out;
}

// Talent rules (same as the game's tooltip): a talent in row r needs 5*r points in the rows above (0..r-1)
// ("Requires 30 points in Affliction") and, if it has one, at least 1 rank in its prerequisite ("Requires 1 rank in Contagion").
// Prerequisite: `req` in the game table; for milestone/capstone the milestone row above (links, any one if several).
// Points below lock the points above: a point cannot be removed if that breaks the requirement of any picked talent.
export const POINTS_PER_ROW = 5;
// milestone/capstone talents (tiered); in the game normal talents never depend on them, only milestones on their own chain
const MILESTONES = new Set(Object.values(TALENTS).flatMap((ts) => ts.flatMap((t) => t.list.filter((x) => x.tier).map((x) => x.key))));
export const spentAbove = (l: TreeLayout, ranks: Record<string, number>, row: number) =>
  l.cells.reduce((n, c) => n + (c.row < row ? ranks[c.key] ?? 0 : 0), 0);
export function addState(l: TreeLayout, ranks: Record<string, number>, key: string) {
  const c = l.cells.find((x) => x.key === key)!;
  const need = c.row * POINTS_PER_ROW, have = spentAbove(l, ranks, c.row);
  // as in the game the prerequisite talent must be at FULL rank: "Requires 3 ranks in Soul Devourer or Soul Link"
  const cmax = (k: string) => l.cells.find((x) => x.key === k)?.max ?? 1;
  const needs = MILESTONES.has(key) ? c.needs ?? [] : (c.needs ?? []).filter((keys) => !keys.every((k) => MILESTONES.has(k)));
  const groups = needs.map((keys) => ({ keys, n: Math.max(...keys.map(cmax)), met: keys.some((k) => (ranks[k] ?? 0) >= cmax(k)) }));
  const ruled = (c.excl ?? []).filter((k) => (ranks[k] ?? 0) > 0); // "Rules out Soul Link": with one picked the other is off
  return { need, have, pointsMet: have >= need, groups, ruled, unlocked: have >= need && groups.every((g) => g.met) && ruled.length === 0, full: (ranks[key] ?? 0) >= c.max };
}
export function canRemove(l: TreeLayout, ranks: Record<string, number>, key: string) {
  const next = { ...ranks, [key]: Math.max(0, (ranks[key] ?? 0) - 1) };
  return l.cells.every((c) => !(next[c.key] ?? 0) || addState(l, next, c.key).unlocked);
}

// {v}/{v2} in a description become the game's number: the value comes from the effect in the exe (v), x100 for
// percentages, multiplied by the rank (rank 1 if not learned). Whole counts like "Every {v}th kill" are not multiplied.
export function talentText(desc: string, c: { v?: number; vs?: number[]; v2?: number; v2s?: number[]; last?: string; max?: number }, rank: number) {
  const r = Math.max(1, rank);
  const f = (x: number) => String(Math.round(x * 100) / 100);
  const base = c.last && c.max && rank >= c.max ? desc.replace(/\.$/, "") + c.last + "." : desc; // text added at the last rank
  return base
    .replace(/(%?)\{v2\}(%?)/g, (m, pre, p) => {
      // Turkish puts the sign first ("%{v2}", "%X"): still a percentage, the sign stays where the text has it
      const pct = (n: number) => (pre ? "%" + f(n * 100) : f(n * 100) + "%");
      const at = c.v2s?.[r - 1]; // v2 that is not linear in the rank (Flametongue 10/20/50)
      if (at !== undefined) return pre || p ? pct(at) : f(at);
      return c.v2 === undefined ? m : pre || p ? pct(c.v2 * r) : f(c.v2 * r);
    })
    .replace(/(%?)X(th)?(%?)/g, (m, pre, th, p) => {
      const pct = (n: number) => (pre ? "%" + f(n * 100) : f(n * 100) + "%");
      const at = c.vs?.[r - 1]; // values not linear in the rank (Windfury Weapon 10/18/..): each rank has its own value
      if (at !== undefined) return pre || p ? pct(at) : f(at);
      return c.v === undefined ? m : th ? pre + f(c.v) + th + p : pre || p ? pct(c.v * r) : f(c.v * r);
    });
}


// ---- builds from before a rework ("old"). When a class's talent or spell data is rewritten, old builds break:
// a) their talents hold a key no longer in the tree, b) they pick a spell or amulet no class has (removed),
// c) the shared row was last updated before that class's rework date (its release).
// For a new rework: add the class and its release date to REWORKED. Nothing else is needed.
export const REWORKED: Record<string, string> = { shaman: "2026-11-01T01:25:30.000Z" };
export const oldLabel = (cls: string) => `Old version of ${CLASSES.find((c) => c.key === cls)?.name ?? cls}`;
export const NO_TALENT_WARNING = "No talent data found in build code";
export const OLD_IMPORT_ERROR = "The talent tree has changed; it could not be imported.";

const ALL_TALENT_KEYS = new Set(Object.entries(TALENTS).flatMap(([c, ts]) => ts.flatMap((t) => treeLayout(c, t.name)?.cells.map((x) => x.key) ?? [])));
export function staleTalentKeys(cls: string, ranks: Record<string, number>): string[] {
  // "stale" = in no tree of any class (keys of another class are leftovers of a class switch, not old data)
  void cls;
  return Object.keys(ranks).filter((k) => ranks[k] > 0 && !ALL_TALENT_KEYS.has(k));
}
// spells the game replaced in place (same ASB2 slot, so codes already read as the new spell): saved builds are renamed on load
export const RENAMED: Record<string, Record<string, string>> = { hunter: { explosive_trap: "kill_command" } }; // 0.140.0
export const renamePick = (cls: string, p: Pick): Pick => {
  const to = (p.t === "spell" || p.t === "legend") && RENAMED[cls]?.[p.k];
  return to ? { ...p, k: to } : p;
};
const retired = (p: Pick) => !CLASSES.some((c) => info(c.key, p));
export function isOldBuild(b: Pick2Build): boolean {
  return staleTalentKeys(b.cls, parseRanks(b.talent)).length > 0 || b.stages.some((s) => s.picks.some(retired));
}
type Pick2Build = { cls: string; talent: string; stages: { picks: Pick[] }[] };
export const isOldRow = (cls: string, talent: string, updatedAt: string) =>
  !!REWORKED[cls] && (updatedAt < REWORKED[cls] || staleTalentKeys(cls, parseRanks(talent)).length > 0);

// ---- spells granted by a talent: Rockbiter Weapon from Rockbiter Initiation joins the spell list on its own when the
// talent is picked (every stage, if missing); the spell can be picked without the talent, and removing the talent deletes nothing. Rule data: GRANTS.
export const GRANTS: Record<string, { cls: string; spell: string }> = { rockbiter_initiation: { cls: "shaman", spell: "rockbiter" }, enh_stormbound_echoes: { cls: "shaman", spell: "stormstrike" } };
export const grantedBy = (cls: string, spell: string) => Object.keys(GRANTS).find((k) => GRANTS[k].cls === cls && GRANTS[k].spell === spell);
export function syncGrants(b: Build) {
  const ranks = parseRanks(b.talent);
  for (const [tk, g] of Object.entries(GRANTS)) {
    if (g.cls !== b.cls) continue;
    const on = (ranks[tk] ?? 0) > 0;
    for (const s of b.stages) {
      const has = s.picks.some((p) => p.t === "spell" && p.k === g.spell);
      if (on && !has) { const p: Pick = { t: "spell", k: g.spell, r: 0 }; if (fit(s.picks, p)) s.picks.push(p); }
    }
  }
}

// at most 51 talent points per build (the game's "51 at most" limit), all three trees together
export const MAX_TALENT_POINTS = 51;
export const totalRanks = (r: Record<string, number>) => Object.values(r).reduce((n, v) => n + (v > 0 ? v : 0), 0);

// a link from the user: only an absolute https address becomes clickable
export function safeHref(link: string): string | null {
  try { const u = new URL(link); return u.protocol === "https:" ? u.href : null; } catch { return null; }
}

export const profileHref = (owner: string, tag: string) => `/asbuilder/u/${encodeURIComponent(owner)}/${tag}`;
