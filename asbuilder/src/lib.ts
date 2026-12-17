import game from "@/data/game.json";
import sprite from "@/data/sprite.json";
import talentLayout from "@/data/talent-layout.json";

// Addon'daki Core.lua ile aynı model: bir seçim { t, k, r (0 = max), r2, ban, alt }.
export type Kind = "spell" | "ring" | "trinket" | "amulet" | "legend";
export type Group = "spell" | "ring" | "trinket" | "amulet";
export type Pick = { t: Kind; k: string; r: number; r2?: number; ban?: boolean; alt?: boolean };
export type Stage = { name: string; picks: Pick[]; note: string; stats: Record<string, number> };
export type Armory = { picks: { set: number; pcs: 4 | 8 }[]; weapons: string[] }; // an 8-piece bonus alone, or up to two 4-piece bonuses from different sets; weapons by slot, "" = none
export type Build = { id: string; rev: number; name: string; cls: string; fill: boolean; link: string; talent: string; stages: Stage[]; shared?: boolean; armory?: Armory };

export type Item = {
  key: string; name: string; ic: number[] | null;
  stat?: string | string[]; rarity?: string; legend?: string; effects?: string[]; remakes?: string[];
  spell?: string; // efsanevi amulet: yeniden yaptığı spell'in adı
  spellIc?: number[] | null; // ve onun ikonu (küçük rozet)
  texts?: string[]; // spell: oyunun ilgili açıklamaları
  needs?: string[]; // talent: sağlanmayan şartlar (kırmızı satırlar)
  rankText?: string; // talent: "Rank 0/3"
};

export const SPRITE = sprite;
// sprite değişince v= değerini artır: dosya adı sabit, tarayıcı eskisini 1 gün tutar
export const SPRITE_URL = "/asbuilder/ikonlar.webp?v=0134";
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

// ASB2 kodundaki "liste" (konum için): spell ve efsanevi amulet = sınıfın spell'leri
export const spellKeysOf = (cls: string): string[] => spellsOf(cls).map((x) => x.key);
export function kindList(kind: Kind, cls: string): Item[] {
  if (kind === "ring") return game.rings as Item[];
  if (kind === "trinket") return game.trinkets as Item[];
  if (kind === "amulet") return game.amulets as Item[];
  return spellsOf(cls);
}

export function info(cls: string, p: Pick): Item | undefined {
  if (p.t === "legend") {
    // efsanevi amulet bir spell'e bağlıdır (addon formatı): her spell için etkisi ayrı
    const s = spellsOf(cls).find((x) => x.key === p.k);
    if (!s?.legend) return undefined; // the spell has no legendary amulet (any more)
    const l = legendByName(s.legend);
    return { key: s.key, name: s.legend ?? "", ic: l?.ic ?? null, rarity: "Legendary", spell: s.name, spellIc: s.ic, effects: s.effects };
  }
  return kindList(p.t, cls).find((i) => i.key === p.k);
}

// Palet sekmeleri addon'la aynı: Spells, Rings, Trinkets, Amulet (sıradan amulet'ler) ve Legendary amulet
// (sınıfın her spell'i için, yeniden yaptığı spell'in küçük ikonuyla). Oyunun ikon vermediği (henüz oyunda
// olmayan) efsanevi amulet'ler listelenmez, ama koddan gelen seçimler yine okunur.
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

// amulet'in ikinci temel statında sayı varsa, ikinci hedef girilebilir (addon: StatTemplate2)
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

// addon: AB.Fit. Bir seçim daha sığıyor mu; ana yerler doluysa alternatif olur.
export function fit(picks: Pick[], p: Pick): boolean {
  if (p.ban) return countBans(picks) < MAX_BAN;
  const g = GROUP[p.t];
  if (countGroup(picks, g) >= MAX[g]) return false;
  const alts = countAlts(picks, g);
  if (p.alt && alts >= ALTS[g]) p.alt = undefined;
  if (!p.alt && countGroup(picks, g) - alts >= MAIN[g]) p.alt = true;
  return true;
}

// ---- talent ağaçları: veri oyundan (game.json), yerleşim şablon görsellerden (talent-layout.json)
export type Talent = { key: string; name: string; ic: number[] | null; desc: string; tier: string | null; req: string | null; sup?: string | null };
export type TalentTree = { name: string; list: Talent[] };
export type TreeCell = { key: string; x: number; y: number; max: number; row: number; col: number; v?: number; vs?: number[]; last?: string; v2?: number; v2s?: number[]; sup?: number; needs?: string[][]; excl?: string[] };
export type TreeLayout = { w: number; h: number; size: number; cells: TreeCell[]; lines: string[][] };
export const TALENTS = game.talents as Record<string, TalentTree[]>;
export const treeSlug = (tree: string) => tree.toLowerCase().replace(/\s+/g, "");
export const treeLayout = (cls: string, tree: string): TreeLayout | undefined =>
  (talentLayout as Record<string, Record<string, TreeLayout>>)[cls]?.[treeSlug(tree)];
// ağaç arka planı: "Classic talent backgrounds" albümünden (public/talents/<sınıf>-<ağaç>.webp)
export const treeBg = (cls: string, tree: string) => `/asbuilder/talents/${cls}-${treeSlug(tree)}.webp`;

// build.talent: { talentAnahtarı: rank, _o: [alma sırası] } JSON'u. Addon anlamaz, olduğu gibi saklar.
// _o: her puan için bir anahtar, alındığı sırayla (rank 3 = 3 kez). Eski build'lerde yok: fullOrder doldurur.
const ORDER_KEY = "_o", PATH_KEY = "_p"; // _p: yapan kişi "Leveling path"i açtı (çubuk + yol haritası görünür)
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
  if (!Object.keys(clean).length) return path ? JSON.stringify({ [PATH_KEY]: 1 }) : ""; // puansızken de Leveling path işareti kalsın
  const left = { ...clean }, o: string[] = [];
  for (const k of order) if (left[k] > 0) { left[k]--; o.push(k); } // en çok rank kadar, bilinmeyen anahtar yok
  return JSON.stringify({ ...clean, ...(o.length ? { [ORDER_KEY]: o } : {}), ...(path ? { [PATH_KEY]: 1 } : {}) });
};
// Her puan için bir anahtar, alma sırasıyla: kayıtlı sıra + (sırası bilinmeyenler) ağaç/satır sırası.
export function fullOrder(cls: string, ranks: Record<string, number>, order: string[]): string[] {
  const left = { ...ranks }, out: string[] = [];
  for (const k of order) if ((left[k] ?? 0) > 0) { left[k]--; out.push(k); }
  for (const t of TALENTS[cls] ?? []) {
    const l = treeLayout(cls, t.name);
    for (const c of [...(l?.cells ?? [])].sort((x, y) => x.row - y.row || x.col - y.col)) while ((left[c.key] ?? 0) > 0) { left[c.key]--; out.push(c.key); }
  }
  return out;
}

// Talent kuralları (oyundaki tooltip'le aynı): satır r'deki talent için üstündeki satırlara (0..r-1) toplam 5*r puan
// ("Requires 30 points in Affliction") ve varsa ön koşul talent'ta en az 1 rank ("Requires 1 rank in Contagion").
// Ön koşul: oyun tablosundaki `req`; milestone/capstone için bir üst milestone satırı (links, birden çoksa herhangi biri).
// Alttan puan almak üstteki puanı kilitler: bir puan, seçili hiçbir talent'ın şartını bozacaksa geri alınamaz.
export const POINTS_PER_ROW = 5;
// milestone/capstone talent'lar (tier'lı); oyunda normal talent'lar bunlara hiç bağlı değil, sadece milestone'lar kendi zincirine
const MILESTONES = new Set(Object.values(TALENTS).flatMap((ts) => ts.flatMap((t) => t.list.filter((x) => x.tier).map((x) => x.key))));
export const spentAbove = (l: TreeLayout, ranks: Record<string, number>, row: number) =>
  l.cells.reduce((n, c) => n + (c.row < row ? ranks[c.key] ?? 0 : 0), 0);
export function addState(l: TreeLayout, ranks: Record<string, number>, key: string) {
  const c = l.cells.find((x) => x.key === key)!;
  const need = c.row * POINTS_PER_ROW, have = spentAbove(l, ranks, c.row);
  // oyundaki gibi ön koşul talent TAM rank'te olmalı: "Requires 3 ranks in Soul Devourer or Soul Link"
  const cmax = (k: string) => l.cells.find((x) => x.key === k)?.max ?? 1;
  const needs = MILESTONES.has(key) ? c.needs ?? [] : (c.needs ?? []).filter((keys) => !keys.every((k) => MILESTONES.has(k)));
  const groups = needs.map((keys) => ({ keys, n: Math.max(...keys.map(cmax)), met: keys.some((k) => (ranks[k] ?? 0) >= cmax(k)) }));
  const ruled = (c.excl ?? []).filter((k) => (ranks[k] ?? 0) > 0); // "Rules out Soul Link": biri seçiliyse diğeri kapalı
  return { need, have, pointsMet: have >= need, groups, ruled, unlocked: have >= need && groups.every((g) => g.met) && ruled.length === 0, full: (ranks[key] ?? 0) >= c.max };
}
export function canRemove(l: TreeLayout, ranks: Record<string, number>, key: string) {
  const next = { ...ranks, [key]: Math.max(0, (ranks[key] ?? 0) - 1) };
  return l.cells.every((c) => !(next[c.key] ?? 0) || addState(l, next, c.key).unlocked);
}

// Açıklamadaki {v}/{v2} yerine oyundaki sayı: değer exe'deki etkiden (v), yüzde işaretliyse x100, rank kadar çarpılır
// (öğrenilmediyse 1. rank). "Every {v}th kill" gibi tam sayılı olanlar çarpılmaz.
export function talentText(desc: string, c: { v?: number; vs?: number[]; v2?: number; v2s?: number[]; last?: string; max?: number }, rank: number) {
  const r = Math.max(1, rank);
  const f = (x: number) => String(Math.round(x * 100) / 100);
  const base = c.last && c.max && rank >= c.max ? desc.replace(/\.$/, "") + c.last + "." : desc; // text added at the last rank
  return base
    .replace(/(%?)\{v2\}(%?)/g, (m, pre, p) => {
      // Turkish puts the sign first ("%{v2}", "%X"): still a percentage, the sign stays where the text has it
      const pct = (n: number) => (pre ? "%" + f(n * 100) : f(n * 100) + "%");
      const at = c.v2s?.[r - 1]; // rank'a göre doğrusal olmayan v2 (Flametongue 10/20/50)
      if (at !== undefined) return pre || p ? pct(at) : f(at);
      return c.v2 === undefined ? m : pre || p ? pct(c.v2 * r) : f(c.v2 * r);
    })
    .replace(/(%?)X(th)?(%?)/g, (m, pre, th, p) => {
      const pct = (n: number) => (pre ? "%" + f(n * 100) : f(n * 100) + "%");
      const at = c.vs?.[r - 1]; // rank'a göre doğrusal olmayanlar (Windfury Weapon 10/18/..): her rank'ın kendi değeri
      if (at !== undefined) return pre || p ? pct(at) : f(at);
      return c.v === undefined ? m : th ? pre + f(c.v) + th + p : pre || p ? pct(c.v * r) : f(c.v * r);
    });
}


// ---- rework'ten önceki ("eski") build'ler. Bir sınıfın talent/spell verisi yeniden yazılınca eski build'ler bozulur:
// a) talent'ında artık ağaçta olmayan anahtar var, b) hiçbir sınıfta olmayan (kalkmış) spell/amulet seçimi var,
// c) yayınlanmış satır, o sınıfın rework tarihinden (yayına çıkış) önce son kez güncellenmiş.
// Yeni bir rework gelirse: REWORKED'a sınıfı ve yayına çıkış tarihini ekle. Başka bir şey gerekmez.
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

// ---- talent'ın verdiği spell: Rockbiter Initiation ile gelen Rockbiter Weapon, talent seçilince spell listesine kendiliğinden
// girer (her aşamaya, eksikse); spell talent'sız da seçilebilir, talent kalkınca bir şey silinmez. Kural verisi: GRANTS.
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

// bir yapıda en çok 51 talent puanı (oyunun "51 at most" sınırı), üç ağaç toplamı
export const MAX_TALENT_POINTS = 51;
export const totalRanks = (r: Record<string, number>) => Object.values(r).reduce((n, v) => n + (v > 0 ? v : 0), 0);

// kullanıcıdan gelen bağlantı: yalnız mutlak https adresi tıklanabilir olur
export function safeHref(link: string): string | null {
  try { const u = new URL(link); return u.protocol === "https:" ? u.href : null; } catch { return null; }
}

export const profileHref = (owner: string, tag: string) => `/asbuilder/u/${encodeURIComponent(owner)}/${tag}`;
