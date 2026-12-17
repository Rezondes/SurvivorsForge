// ASB2 profile/build code: byte for byte the same as AB.Export / ImportV4 in the addon (Core.lua).
import { CLASSES, MAX_TALENT_POINTS, NO_TALENT_WARNING, OLD_IMPORT_ERROR, REWORKED, STAGE_NAMES, STAT_KEYS, TALENTS, fit, info, kindList, newBuild, noteOf, num, packRanks, parseRanks, setNote, staleTalentKeys, syncGrants, treeLayout, type Build, type Kind, type Pick } from "@/lib";
import ARMORY from "@/data/armory.json";

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const B64I = new Map([...B64].map((c, i) => [c, i]));
const KIND_ID: Record<Kind, number> = { spell: 0, ring: 1, trinket: 2, amulet: 3, legend: 4 };
const KIND_OF: Kind[] = ["spell", "ring", "trinket", "amulet", "legend"];
const te = new TextEncoder();
const td = new TextDecoder();

function enc(b: number[]): string {
  let out = "";
  for (let i = 0; i < b.length; i += 3) {
    const [x, y, z] = [b[i], b[i + 1], b[i + 2]];
    const n = x * 65536 + (y ?? 0) * 256 + (z ?? 0);
    out += B64[Math.floor(n / 262144)] + B64[Math.floor(n / 4096) % 64];
    if (y !== undefined) out += B64[Math.floor(n / 64) % 64];
    if (z !== undefined) out += B64[n % 64];
  }
  return out;
}

function dec(s: string): number[] | null {
  const out: number[] = [];
  for (let i = 0; i < s.length; i += 4) {
    const v: number[] = [];
    for (let k = 0; k < 4 && i + k < s.length; k++) {
      const x = B64I.get(s[i + k]);
      if (x === undefined) return null;
      v.push(x);
    }
    if (v.length < 2) return null;
    const n = v[0] * 262144 + v[1] * 4096 + (v[2] ?? 0) * 64 + (v[3] ?? 0);
    out.push(Math.floor(n / 65536));
    if (v.length >= 3) out.push(Math.floor(n / 256) % 256);
    if (v.length >= 4) out.push(n % 256);
  }
  return out;
}

function sum2(s: string): string {
  let a = 1, b = 0;
  for (let i = 0; i < s.length; i++) {
    a = (a + s.charCodeAt(i)) % 251;
    b = (b + a) % 251;
  }
  const n = (a * 251 + b) % 4096;
  return B64[Math.floor(n / 64)] + B64[n % 64];
}

function keyHash(key: string): number {
  let h = 7;
  for (const c of te.encode(key)) h = (h * 31 + c) % 65536;
  return h;
}

function putVar(out: number[], n: number) {
  n = Math.max(0, Math.floor(n));
  while (n >= 128) { out.push(128 + (n % 128)); n = Math.floor(n / 128); }
  out.push(n);
}
function putBytes(out: number[], b: ArrayLike<number>) {
  putVar(out, b.length);
  for (let i = 0; i < b.length; i++) out.push(b[i]);
}
const putStr = (out: number[], s: string) => putBytes(out, te.encode(s));

class Reader {
  i = 0;
  constructor(private b: number[]) {}
  var(): number | null {
    let v = 0, mul = 1;
    for (;;) {
      if (this.i >= this.b.length || mul > 2097152) return null;
      const c = this.b[this.i++];
      v += (c % 128) * mul;
      if (c < 128) return v;
      mul *= 128;
    }
  }
  byte(): number | null { return this.i < this.b.length ? this.b[this.i++] : null; }
  bytes(): number[] | null {
    const len = this.var();
    if (len === null || this.i + len > this.b.length) return null;
    const s = this.b.slice(this.i, this.i + len);
    this.i += len;
    return s;
  }
  str(): string | null {
    const b = this.bytes();
    return b && td.decode(Uint8Array.from(b));
  }
}

const oneLine = (s: string) => s.replace(/[\r\n]/g, " ");
const id = (p: Pick) => p.t + "\u0001" + p.k;

function statsText(stats: Record<string, number>) {
  return STAT_KEYS.filter((k) => stats[k] !== undefined).map((k) => `${k}=${num(stats[k])}`).join(",");
}

// the ASB2 body (without checksum and "ASB2:" prefix); the profile code embeds it as is
function buildBytes(b: Build): number[] {
  const stages = b.stages.map((s) => ({ ...s, picks: s.picks.filter((p) => info(b.cls, p)) })); // hidden spells of another class stay out of the code
  const out: number[] = [4];
  putStr(out, b.cls);
  out.push(b.fill === false ? 0 : 1);
  putStr(out, oneLine(b.name));
  const items: Pick[] = [];
  const index = new Map<string, number>();
  for (const s of stages) for (const p of s.picks) if (!index.has(id(p))) { items.push(p); index.set(id(p), items.length); }
  putVar(out, items.length);
  for (const it of items) {
    const pos = kindList(it.t, b.cls).findIndex((x) => x.key === it.k) + 1;
    putVar(out, pos * 8 + KIND_ID[it.t]);
    const h = keyHash(it.k);
    out.push(Math.floor(h / 256), h % 256);
  }
  out.push(stages.length);
  stages.forEach((s, i) => {
    const name = oneLine(s.name);
    putStr(out, name === STAGE_NAMES[i] ? "" : name);
    putVar(out, s.picks.length);
    for (const p of s.picks) {
      putVar(out, (index.get(id(p))! - 1) * 4 + (p.ban ? 1 : p.alt ? 2 : 0));
      putVar(out, Math.floor((p.r || 0) * 10 + 0.5));
    }
    putStr(out, s.note);
  });
  // link and extras come last: older versions stop reading before them
  const seconds: string[] = [];
  stages.forEach((s, i) => s.picks.forEach((p) => { if ((p.r2 ?? 0) > 0) seconds.push(`${i + 1}.${index.get(id(p))}=${num(p.r2!)}`); }));
  const st = stages.map((s, i) => [i + 1, statsText(s.stats)] as const).filter(([, t]) => t).map(([i, t]) => `${i}:${t}`);
  const extra = st.length || seconds.length ? `${st.join("|")};${seconds.join(",")}` : "";
  const tc = talentToCode(b.cls, b.talent);
  const ac = armoryToCode(b);
  if (b.link || extra || tc || ac) putStr(out, b.link);
  if (extra || tc || ac) putStr(out, extra);
  if (tc || ac) putStr(out, tc);
  if (ac) putStr(out, ac); // after the talents: the addon stops reading before it
  return out;
}

// Armory travels as "1|set.pcs,set.pcs|weapon,weapon": set = index in the class's six sets, pcs = 4 or 8,
// weapon = index in that slot's item list (empty = none). The version digit lets the format change later.
function armoryToCode(b: Build): string {
  const data = ARMORY[b.cls as keyof typeof ARMORY];
  const a = b.armory;
  if (!data || !a) return "";
  const picks = a.picks.filter((p) => data.sets[p.set] && (p.pcs === 4 || p.pcs === 8)).map((p) => `${p.set}.${p.pcs}`);
  const weapons = data.weapons.map((w, i) => { const at = w.items.findIndex((x) => x.name === a.weapons[i]); return at >= 0 ? String(at) : ""; });
  return picks.length || weapons.some(Boolean) ? `1|${picks.join(",")}|${weapons.join(",")}` : "";
}

function armoryFromCode(cls: string, code: string): Build["armory"] {
  const data = ARMORY[cls as keyof typeof ARMORY];
  const [v, pk = "", wp = ""] = code.split("|");
  if (!data || v !== "1") return undefined;
  let picks = pk.split(",").map((x) => x.split(".").map(Number)).filter(([set, pcs]) => data.sets[set] && (pcs === 4 || pcs === 8)).map(([set, pcs]) => ({ set, pcs: pcs as 4 | 8 }));
  // same rule as the panel: one 8-piece bonus alone, or two 4-piece bonuses from two different sets
  if (picks.some((p) => p.pcs === 8)) picks = picks.filter((p) => p.pcs === 8).slice(0, 1);
  else picks = picks.filter((p, i) => picks.findIndex((q) => q.set === p.set) === i).slice(0, 2);
  const weapons = data.weapons.map((w, i) => { const at = wp.split(",")[i]; return (at ? w.items[Number(at)]?.name : "") ?? ""; }); // "" = no weapon, not item 0
  return picks.length || weapons.some(Boolean) ? { picks, weapons } : undefined;
}

// Talents travel as "Tree/key=rank;Tree/key=rank" (the launcher's AZST1 payload). The site keeps its own JSON
// in build.talent (ranks + take order); the order is not in a code, fullOrder fills it in.
function talentToCode(cls: string, talent: string): string {
  const ranks = parseRanks(talent);
  return (TALENTS[cls] ?? []).flatMap((t) => t.list.filter((x) => ranks[x.key] > 0).map((x) => `${t.name}/${x.key}=${ranks[x.key]}`)).join(";");
}

function talentFromCode(cls: string, code: string): string {
  const ranks: Record<string, number> = {};
  let total = 0;
  for (const part of code.split(";")) {
    const eq = part.lastIndexOf("="), slash = part.indexOf("/");
    const tree = (TALENTS[cls] ?? []).find((t) => t.name === part.slice(0, slash));
    const key = part.slice(slash + 1, eq), n = Number(part.slice(eq + 1));
    const max = tree && treeLayout(cls, tree.name)?.cells.find((c) => c.key === key)?.max;
    if (!max || !(n >= 1) || ranks[key] || total + Math.min(n, max) > MAX_TALENT_POINTS) continue;
    ranks[key] = Math.min(n, max);
    total += ranks[key];
  }
  return packRanks(ranks);
}

export function exportBuild(b: Build): string {
  const data = enc(buildBytes(b));
  return "ASB2:" + sum2(data) + data;
}

const BAD = "The code is damaged or incomplete.";
// warn: the build was imported but its talents were dropped (a reworked class's old talent tree)
export type ImportResult = { build: Build; skipped: number; warn?: string } | { error: string };

export function importBuild(code: string, strict = false): ImportResult {
  code = code.replace(/\s/g, "");
  const m = /^ASB2:(..)(.+)$/s.exec(code);
  if (!m) return { error: /^ASB1:/.test(code) ? "This is an old ASB1 code. Export it again from the current addon." : "This is not an ASBuilder code." };
  if (sum2(m[2]) !== m[1]) return { error: BAD };
  const body = dec(m[2]);
  if (!body) return { error: BAD };
  return readBody(body, strict);
}

function readBody(body: number[], strict = false): ImportResult {
  const r = new Reader(body);
  if (r.var() !== 4) return { error: BAD };
  const cls = r.str();
  if (cls === null) return { error: BAD };
  if (!CLASSES.some((c) => c.key === cls)) return { error: "Unknown class in the code." };
  const fill = r.var(), name = r.str(), nItems = r.var();
  if (fill === null || name === null || nItems === null) return { error: BAD };

  const items: ({ t: Kind; k: string } | null)[] = [];
  for (let i = 0; i < nItems; i++) {
    const ref = r.var(), hi = r.byte(), lo = r.byte();
    if (ref === null || hi === null || lo === null) return { error: BAD };
    const hash = hi * 256 + lo;
    const kind = KIND_OF[ref % 8];
    const list = kind ? kindList(kind, cls) : [];
    const pos = Math.floor(ref / 8);
    let d = list[pos - 1] && keyHash(list[pos - 1].key) === hash ? list[pos - 1] : undefined;
    if (!d) { // position shifted: find it by fingerprint, do not guess between two candidates
      const found = list.filter((x) => keyHash(x.key) === hash);
      if (found.length === 1) d = found[0];
    }
    items.push(kind && d ? { t: kind, k: d.key } : null);
  }

  const b = newBuild(cls);
  b.fill = fill !== 0;
  b.name = name || "New build";
  const nStages = r.var();
  if (nStages === null) return { error: BAD };
  let skipped = 0;
  const placed: Record<number, Record<number, Pick>> = {};
  for (let i = 0; i < nStages; i++) {
    const vname = r.str(), count = r.var();
    if (vname === null || count === null) return { error: BAD };
    const stage = b.stages[i];
    for (let j = 0; j < count; j++) {
      const ref = r.var(), target = r.var();
      if (ref === null || target === null) return { error: BAD };
      const itemIdx = Math.floor(ref / 4) + 1;
      const it = items[itemIdx - 1];
      const flag = ref % 4;
      if (!stage) continue;
      if (!it) { skipped++; continue; }
      const p: Pick = { t: it.t, k: it.k, r: target / 10 };
      if (flag === 1) { p.ban = true; p.r = 0; } else if (flag === 2) p.alt = true;
      const room = fit(stage.picks, p);
      if (info(cls, p) && !stage.picks.some((x) => x.t === p.t && x.k === p.k) && room) {
        stage.picks.push(p);
        (placed[i + 1] ??= {})[itemIdx] = p;
      } else skipped++;
    }
    const notes = r.str();
    if (notes === null) return { error: BAD };
    if (stage) { if (vname) stage.name = vname; stage.note = notes; }
  }
  b.link = r.str() ?? "";
  const extra = r.str();
  if (extra) {
    const [stats = "", seconds = ""] = extra.split(";", 2);
    for (const [, vi, list] of stats.matchAll(/(\d+):([^|]*)/g)) {
      const s = b.stages[Number(vi) - 1];
      if (s) for (const [, k, x] of list.matchAll(/(\w+)=([\d.]+)/g)) if (STAT_KEYS.includes(k)) s.stats[k] = Number(x);
    }
    for (const [, vi, it, v] of seconds.matchAll(/(\d+)\.(\d+)=([\d.]+)/g)) {
      const p = placed[Number(vi)]?.[Number(it)];
      if (p) p.r2 = Number(v);
    }
  }
  const tc = r.str();
  // strict: a reworked class's code with no talent data at all comes from before the rework (older addons wrote none)
  let warn: string | undefined;
  if (strict && !tc && REWORKED[cls]) warn = NO_TALENT_WARNING;
  if (tc) {
    // strict (single-build import, publishing): refuse a code whose talents are no longer in the tree (a reworked class)
    if (strict && staleTalentKeys(cls, Object.fromEntries(tc.split(";").map((x) => [x.slice(x.indexOf("/") + 1, x.lastIndexOf("=")), 1]))).length) warn = OLD_IMPORT_ERROR;
    else b.talent = talentFromCode(cls, tc);
  }
  const ac = r.str();
  if (ac) b.armory = armoryFromCode(cls, ac);
  syncGrants(b);
  setNote(b, noteOf(b));
  b.fill = true; // the "fill empty slots first" switch is gone from the UI: always on
  return { build: b, skipped, warn };
}

// ---- profile code (ASBP): all builds. Each build carries a fixed `id` and `rev`; a deleted build
// leaves a delete marker without a body. The body is the ASB2 body (the addon uses the same reader).
// `talent`: talent data entered on the site; the addon does not read it but keeps and returns it unchanged.
const PROFILE_VERSION = 5;
const MAX_ENTRIES = 300;

export type ProfileEntry = { id: string; rev: number; deleted: boolean; build?: Build; skipped?: number };

export function exportProfile(builds: Build[], tomb: Record<string, number>): string {
  const out: number[] = [PROFILE_VERSION];
  const dead = Object.entries(tomb).filter(([id]) => !builds.some((b) => b.id === id));
  putVar(out, builds.length + dead.length);
  for (const b of builds) {
    putStr(out, b.id);
    putVar(out, b.rev);
    out.push(0);
    putBytes(out, buildBytes(b));
    putStr(out, b.talent);
  }
  for (const [id, rev] of dead) { putStr(out, id); putVar(out, rev); out.push(1); }
  const data = enc(out);
  return "ASBP:" + sum2(data) + data;
}

export function importProfile(code: string): { entries: ProfileEntry[] } | { error: string } {
  code = code.replace(/\s/g, "");
  const m = /^ASBP:(..)(.+)$/s.exec(code);
  if (!m) return { error: "This is not an ASBuilder profile code." };
  if (sum2(m[2]) !== m[1]) return { error: BAD };
  const body = dec(m[2]);
  if (!body) return { error: BAD };
  const r = new Reader(body);
  if (r.var() !== PROFILE_VERSION) return { error: BAD };
  const n = r.var();
  if (n === null || n > MAX_ENTRIES) return { error: BAD };
  const entries: ProfileEntry[] = [];
  for (let i = 0; i < n; i++) {
    const id = r.str(), rev = r.var(), flag = r.byte();
    if (!id || rev === null || flag === null) return { error: BAD };
    if (flag === 1) { entries.push({ id, rev, deleted: true }); continue; }
    const raw = r.bytes(), talent = r.str();
    if (!raw || talent === null) return { error: BAD };
    const res = readBody(raw);
    if ("error" in res) return res;
    // the addon may hold a talent code (it got one in an ASB2 code); the site keeps its own JSON
    const tj = talent && !talent.startsWith("{") ? talentFromCode(res.build.cls, talent) : talent;
    const nb = { ...res.build, id, rev, talent: tj };
    syncGrants(nb);
    entries.push({ id, rev, deleted: false, build: nb, skipped: res.skipped });
  }
  return { entries };
}

export const bodyCode = (b: Build) => { const d = enc(buildBytes(b)); return "ASB2:" + sum2(d) + d; };
