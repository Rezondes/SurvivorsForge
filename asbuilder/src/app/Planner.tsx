"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import Tour, { tourSeen } from "./Tour";
import { boot, combineProfiles, startTransfer, transferEnabled } from "@/handoff";
import { hydrate, profileKey, type Backup, type Profile, type Publication } from "@/profiles";
import { HUMAN_FAIL, READ_ONLY_MSG, humanToken } from "@/turnstile";
import { LangSelect, restoreLang, tf, tx, useLang } from "@/i18n";
import ARMORY from "@/data/armory.json";
import { exportBuild, exportProfile, importBuild, importProfile, type ProfileEntry } from "@/codec";
import { apply, diffBuilds, fingerprint, plan, ready, type Choice, type Item as MergeItem } from "@/merge";
import {
  ALTS, SPRITE_URL, CLASSES, GROUP, GROUPS, oldLabel, TABS, TALENTS, MAIN, MAX_TALENT_POINTS, addState, canRemove, fullOrder, isOldBuild, NOTE_MAX, noteOf, setNote, packRanks, parseOrder, renamePick, parsePath, parseRanks, syncGrants, talentText, totalRanks, treeBg, treeSlug, treeLayout, MAX, MAX_BAN, SPRITE, STAT_KEYS, STAT_LABEL, STAT_UNIT,
  countAlts, countBans, countGroup, fit, hasSecondTarget, info, kindList, newBuild, palette, picksOf, statText,
  type Build, type Group, type Item, type Kind, type Pick, type Tab,
  profileHref,
} from "@/lib";

const STORE = "asb.profile.v1"; // old browser-wide profile; now one profile per account (profileKey), guest read falls back to this
const SKIP = "asb.auth.skip";
const OLD_STORE = "asb.builds.v1";

// "1" signed in, "0" no session, unset = unknown. A "0" browser skips /api/me (one Vercel function call per visit); only the sign-in flows below flip it back.
const ME = "asb.me";
type Me = { id: string; name: string; tag: string };
const mark = (signedIn: boolean) => { try { localStorage.setItem(ME, signedIn ? "1" : "0"); } catch {} };
type Mode = "loadout" | "talents" | "armory" | "gallery";

const CHOICE_LABEL: Record<Choice, string> = {
  add: "Add", take: "Take the game's", keep: "Keep mine", site: "Keep mine", game: "Take the game's", both: "Keep both",
  delete: "Delete it", restore: "Bring it back", skip: "Leave it",
};
const KIND_LABEL = { new: "New in the game", updated: "Changed in the game", conflict: "Changed in both places", deleted: "Deleted in the game", delconflict: "Deleted in the game, changed here", restore: "Deleted here, changed in the game" };

type ArmoryWeapon = { name: string; ic: string | null; tier: number };
type ArmorySet = { name: string; rarity: string; b4: string; b8: string; b8s?: string; tier: number };
type ArmoryData = { sets: ArmorySet[]; weapons: { slot: string; items: ArmoryWeapon[] }[] };

// display order by tier (Common, Uncommon, Rare, Epic, PvP, Tier 0.5, Legendary); the set index in codes stays the array index
const SET_RANK = [0, 1, 2, 3, 6, 4, 5];
const bySetRank = (sets: ArmorySet[]) => sets.map((s, i) => [s, i] as const).sort((x, y) => SET_RANK[x[0].tier] - SET_RANK[y[0].tier]);
// 8-piece text; a set with a 5-star version (Tier 0.5) shows the 3-star line, then the 5-star line under it
const B8 = ({ s }: { s: ArmorySet }) => s.b8s ? <span>{tx(s.b8)}<br /><em className="arm5">{tx(s.b8s)}</em></span> : <span>{tx(s.b8)}</span>;

// Set and weapon choice only (no piece stats): the bonus lines double as the 4/8-piece picker; weapons sit beside the set of their tier.
function ArmoryPanel({ build, edit }: { build: Build; edit: (fn: (b: Build) => void) => void }) {
  const data = (ARMORY as Record<string, ArmoryData>)[build.cls];
  if (!data) return null;
  const a = build.armory;
  const picks = a?.picks ?? [];
  const has = (set: number, pcs: 4 | 8) => picks.some((p) => p.set === set && p.pcs === pcs);
  const save = (b: Build, p: { set: number; pcs: 4 | 8 }[], w = b.armory?.weapons ?? []) => { b.armory = { picks: p, weapons: w }; };
  // 8 pieces = one 8-piece bonus; or two 4-piece bonuses from two different sets
  const choose = (set: number, pcs: 4 | 8) => edit((b) => {
    if (has(set, pcs)) return save(b, picks.filter((p) => !(p.set === set && p.pcs === pcs)));
    if (pcs === 8) return save(b, [{ set, pcs }]);
    const fours = picks.filter((p) => p.pcs === 4 && p.set !== set);
    save(b, [...fours.slice(-1), { set, pcs }]);
  });
  const weapon = (i: number, v: string) => edit((b) => { const w = [...(b.armory?.weapons ?? [])]; w[i] = w[i] === v ? "" : v; save(b, b.armory?.picks ?? [], w); });
  const worn = data.weapons.map((w, i) => ({ slot: w.slot, name: a?.weapons[i] ?? "" })).filter((w) => w.name);
  return (
    <section className="armory">
      <h2>{tx("Armory")}</h2>
      {bySetRank(data.sets).map(([s, i]) => (
        <div key={s.name} className="armrow">
          <div className={`armset rar-${s.rarity.toLowerCase()} ${picks.some((p) => p.set === i) ? "on" : ""}`}>
            <b>{tx(s.name)} <span>{tx(s.tier === 6 ? "Tier 0.5" : s.rarity)}</span></b>
            {([4, 8] as const).map((n) => (
              <button key={n} className={has(i, n) ? "on" : ""} aria-pressed={has(i, n)} onClick={() => choose(i, n)}>
                <i>{n}</i>{n === 4 ? <span>{tx(s.b4)}</span> : <B8 s={s} />}
              </button>
            ))}
          </div>
          <div className={`armwp rar-${s.rarity.toLowerCase()}`}>
            {data.weapons.map((w, wi) => w.items.filter((it) => it.tier === s.tier).map((it) => (
              <button key={it.name} className={`armw ${a?.weapons[wi] === it.name ? "on" : ""}`} title={`${tx(w.slot)}: ${tx(it.name)}`} aria-label={tx(it.name)} aria-pressed={a?.weapons[wi] === it.name} onClick={() => weapon(wi, it.name)}>
                {it.ic ? <img src={`/asbuilder/weapons/${it.ic}.webp`} alt="" width={40} height={40} /> : <span className="hole" />}
              </button>
            )))}
          </div>
        </div>
      ))}
      {worn.length > 0 && <p className="armworn">{worn.map((w) => `${tx(w.slot)}: ${tx(w.name)}`).join(" · ")}</p>}
    </section>
  );
}

// Read-only version for the public build page: only what the author picked.
export function ArmoryView({ build }: { build: Build }) {
  const data = (ARMORY as Record<string, ArmoryData>)[build.cls];
  const a = build.armory;
  const picks = (a?.picks ?? []).filter((p) => data?.sets[p.set]);
  const worn = data ? data.weapons.map((w, i) => ({ slot: w.slot, it: w.items.find((x) => x.name === a?.weapons[i]) })).filter((w) => w.it) : [];
  if (!picks.length && !worn.length) return null;
  return (
    <section className="armory pubarmory">
      <h2>{tx("Armory")}</h2>
      <div className="armpicks">
        {picks.map((p) => {
          const s = data.sets[p.set];
          return (
            <div key={`${p.set}.${p.pcs}`} className={`armset on rar-${s.rarity.toLowerCase()}`}>
              <b>{tx(s.name)} <span>{tx(s.tier === 6 ? "Tier 0.5" : s.rarity)}</span></b>
              <p><i>{p.pcs}</i>{p.pcs === 4 ? <span>{tx(s.b4)}</span> : <B8 s={s} />}</p>
            </div>
          );
        })}
        {worn.map((w) => (
          <div key={w.slot} className={`armset on armwv rar-${["common", "uncommon", "rare", "epic", "legendary", "pvp", "epic"][w.it!.tier]}`}>
            <span className="armw on">{w.it!.ic ? <img src={`/asbuilder/weapons/${w.it!.ic}.webp`} alt="" width={40} height={40} /> : <span className="hole" />}</span>
            <b>{tx(w.it!.name)} <span>{tx(w.slot)}</span></b>
          </div>
        ))}
      </div>
    </section>
  );
}

export function Icon({ item, size = 44 }: { item?: Item; size?: number }) {
  const s = size / SPRITE.size;
  const pos = item?.ic;
  return (
    <span
      className={pos ? "icon" : "icon noic"}
      style={{
        width: size, height: size,
        backgroundImage: pos ? `url(${SPRITE_URL})` : undefined,
        backgroundSize: `${SPRITE.w * s}px ${SPRITE.h * s}px`,
        backgroundPosition: pos ? `-${pos[0] * s}px -${pos[1] * s}px` : undefined,
      }}
    >
      {!pos && item ? "?" : null}
    </span>
  );
}

// small icon of the spell a legendary amulet reworks (the same amulet is a separate choice per spell)
export function Badge({ item }: { item: Item }) {
  return item.spellIc ? <span className="mini"><Icon item={{ key: item.key, name: item.spell ?? "", ic: item.spellIc }} size={20} /></span> : null;
}

// box that shows what an item gives on hover (like the game's tooltip)
type TipKind = Kind | "talent" | "talentro"; // talentro: read-only (shared build page), no click hint
export type TipState = { item: Item; t: TipKind; x: number; y: number };
const NAME_COLOR: Record<string, string> = { uncommon: "#5dff4a", rare: "#4f9cff", epic: "#c06bff", legendary: "#ff8c1a" };
export function TipBox({ tip, cls }: { tip: TipState; cls: string }) {
  const { item, t } = tip;
  const stats = (Array.isArray(item.stat) ? item.stat : item.stat ? [statText(item)] : []).map(tx);
  const rows: { text: string; c: string }[] = [];
  if (t === "spell") {
    rows.push({ text: tx(cls), c: "dim" });
    if (item.legend) rows.push({ text: tf("Legendary amulet: {name}", { name: tx(item.legend) }), c: "orange" });
    (item.texts ?? []).forEach((x) => rows.push({ text: tx(x), c: "green" }));
    (item.effects ?? []).forEach((x) => rows.push({ text: tx(x), c: "green" }));
  } else if (t === "talent" || t === "talentro") {
    (item.needs ?? []).forEach((x) => rows.push({ text: x, c: "red" }));
    if (item.spell) rows.push({ text: tx(item.spell), c: "red" });
    (item.texts ?? []).forEach((x) => rows.push({ text: x, c: "gold" }));
    if (t === "talent") rows.push({ text: tx("Left-click: add a rank. Right-click: remove one."), c: "dim" });
  } else if (t === "legend") {
    rows.push({ text: tx("Legendary amulet"), c: "dim" }, { text: tf("Remakes {name}", { name: tx(item.spell ?? "") }), c: "dim" });
    (item.effects ?? []).forEach((x) => rows.push({ text: tx(x), c: "green" }));
    rows.push({ text: tx("Offered only once you know the spell."), c: "dim" });
  } else if (t === "amulet") {
    rows.push({ text: tf("{rarity} amulet", { rarity: tx(item.rarity ?? "Common") }), c: "dim" });
    stats.forEach((x) => rows.push({ text: x, c: "green" }));
    rows.push({ text: tx("Base values. Offered again while worn, they grow toward 3x."), c: "dim" });
  } else {
    rows.push({ text: tx(t === "ring" ? "Ring" : "Trinket"), c: "dim" }, { text: tx(statText(item)), c: "green" });
  }
  // measure the box; if it does not fit to the right or below, put it left of / above the cursor
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth, h = el.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
    let left = tip.x + 16, top = tip.y + 18;
    if (left + w > vw - 8) left = Math.max(8, tip.x - w - 16);
    if (top + h > vh - 8) top = Math.max(8, tip.y - h - 14);
    setPos((p) => (p && p.left === left && p.top === top ? p : { left, top }));
  }, [tip.x, tip.y, tip.item]);
  const rar = item.rarity?.toLowerCase();
  return (
    <div ref={ref} className="tipbox" style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? "visible" : "hidden" }} role="tooltip">
      {t === "talent" || t === "talentro" ? (
        <div className="tiphead">
          <Icon item={item} size={40} />
          <div><b>{tx(item.name)}</b><span className="dim">{item.rankText}</span></div>
        </div>
      ) : (
        <b style={{ color: (rar && NAME_COLOR[rar]) || (t === "spell" ? "#ffd77a" : "#fff") }}>{tx(item.name)}</b>
      )}
      {rows.map((r, i) => <span key={i} className={r.c}>{r.text}</span>)}
    </div>
  );
}

// hover box state plus the events spread onto items (shared by the Planner and the /b page)
export function useTip() {
  const [tipAt, setTipAt] = useState<TipState | null>(null);
  const tp = (item: Item, t: TipKind) => ({
    onMouseEnter: (e: React.MouseEvent) => setTipAt({ item, t, x: e.clientX, y: e.clientY }),
    onMouseMove: (e: React.MouseEvent) => setTipAt((c) => (c ? { ...c, x: e.clientX, y: e.clientY } : c)),
    onMouseLeave: () => setTipAt(null),
  });
  return { tipAt, tp, clearTip: () => setTipAt(null) };
}

// stamp to skip the gallery's CDN cache after one's own publish, delete or vote (valid 2 minutes)

// stamp to skip the gallery's CDN cache after one's own publish, delete or vote (valid 2 minutes)
export const touchGallery = () => { try { sessionStorage.setItem("asb.gal", String(Date.now())); } catch {} };
const galStamp = () => { try { const t = Number(sessionStorage.getItem("asb.gal")); return t && Date.now() - t < 120000 ? String(t) : ""; } catch { return ""; } };

async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  const t = document.createElement("textarea");
  t.value = text; document.body.append(t); t.select();
  const ok = document.execCommand("copy");
  t.remove();
  return ok;
}

// Talent trees: unpicked talents are faded, ranks show as an n/max badge, links are gold. Left click adds a rank, right click
// removes one. Rule (lib.ts): row r needs 5*r points in the rows above; a point that would break those below cannot be removed.
function TalentTree({ cls, tree, layout, ranks, total, set, reset, tp, say, readOnly, hot }: { hot?: string | null; readOnly?: boolean; cls: string; reset: () => void; total: number; tree: { name: string; list: { key: string; name: string; ic: number[] | null; desc: string; tier: string | null; sup?: string | null }[] }; layout: NonNullable<ReturnType<typeof treeLayout>>; ranks: Record<string, number>; set: (key: string, rank: number) => void; tp: (item: Item, t: TipKind) => object; say: (m: string) => void }) {
  const by = Object.fromEntries(tree.list.map((t) => [t.key, t]));
  const pos = Object.fromEntries(layout.cells.map((c) => [c.key, c]));
  const spent = layout.cells.reduce((n, c) => n + (ranks[c.key] ?? 0), 0);
  return (
    <div className={`tree ${readOnly ? "ro" : ""}`}>
      <h2><span>{tx(tree.name)} <span className="pts">{tf("{n} points", { n: spent })}</span></span> {!readOnly && <button className="btn gray sm treset" disabled={!spent} onClick={reset}>{tx("Reset")}</button>}</h2>
      <div className="tcanvas" style={{ aspectRatio: `${layout.w} / ${layout.h}`, backgroundImage: `linear-gradient(#0008, #0008), url(${treeBg(cls, tree.name)})` }}>
        <svg className="tlines" viewBox={`0 0 ${layout.w} ${layout.h}`} aria-hidden>
          {layout.lines.map(([from, to]) => {
            const f = pos[from], t = pos[to];
            if (!f || !t) return null;
            return <line key={from + to} x1={f.x} y1={f.y + layout.size / 2} x2={t.x} y2={t.y - layout.size / 2} className={(ranks[to] ?? 0) > 0 && (ranks[from] ?? 0) > 0 ? "on" : ""} />;
          })}
        </svg>
        {layout.cells.map((c) => {
          const t = by[c.key];
          if (!t) return null;
          const r = ranks[c.key] ?? 0;
          const st = addState(layout, ranks, c.key);
          const locked = r === 0 && !st.unlocked;
          // as in the game: unmet requirements are listed as red lines
          const needs = readOnly ? [] : [
            ...(st.pointsMet ? [] : [tf("Requires {n} points in {tree}", { n: st.need, tree: tx(tree.name) })]),
            ...st.groups.filter((g) => !g.met).map((g) => tf(g.n > 1 ? "Requires {n} ranks in {names}" : "Requires {n} rank in {names}", { n: g.n, names: g.keys.map((k) => tx(by[k]?.name ?? k)).join(` ${tx("or")} `) })),
            ...st.ruled.map((k) => tf("Ruled out by {name}", { name: tx(by[k]?.name ?? k) })),
            ...(st.unlocked && !st.full && total >= MAX_TALENT_POINTS ? [tf("No talent points left ({n} at most)", { n: MAX_TALENT_POINTS })] : []),
          ];
          const warn = needs.length ? needs.join(". ") + "." : undefined;
          const stuck = !readOnly && r > 0 && !canRemove(layout, ranks, c.key);
          return (
            <button
              key={c.key} className={`tnode ${hot === c.key ? "hot" : ""} ${r > 0 ? "on" : ""} ${r >= c.max ? "full" : ""} ${locked ? "locked" : ""}`}
              style={{ left: `${(c.x / layout.w) * 100}%`, top: `${(c.y / layout.h) * 100}%`, width: `${(layout.size / layout.w) * 100}%` }}
              {...tp({ key: t.key, name: t.name, ic: t.ic, rarity: t.tier ?? undefined, needs, spell: stuck ? "Talents below depend on this point." : undefined, rankText: tf("Rank {r}/{max}", { r, max: c.max }), texts: [talentText(tx(t.desc), c, r), ...(t.sup ? [talentText(tx(t.sup), { v: c.sup }, 1)] : [])] }, readOnly ? "talentro" : "talent")}
              onClick={readOnly ? undefined : () => { if (st.full) return; if (!st.unlocked) say(warn!); else if (total >= MAX_TALENT_POINTS) say(tf("No talent points left ({n} at most).", { n: MAX_TALENT_POINTS })); else set(c.key, r + 1); }}
              onContextMenu={readOnly ? undefined : (e) => { e.preventDefault(); if (r === 0) return; if (canRemove(layout, ranks, c.key)) set(c.key, r - 1); else say(tx("Remove the talents below first: they need this point to stay unlocked.")); }}
            >
              {t.ic && <span className="ticon" style={{ backgroundImage: `url(${SPRITE_URL})`, backgroundSize: `${(SPRITE.w / SPRITE.size) * 100}% ${(SPRITE.h / SPRITE.size) * 100}%`, backgroundPosition: `${(t.ic[0] / (SPRITE.w - SPRITE.size)) * 100}% ${(t.ic[1] / (SPRITE.h - SPRITE.size)) * 100}%` }} />}
              <span className="trank">{r}/{c.max}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// Pick order road map: one icon per point, left to right, wrapping when full. A click moves the slider to that point.
// Drag and drop only with a mouse: on touch screens it fights scrolling (the arrow buttons do the same job)
const finePointer = () => typeof matchMedia !== "undefined" && matchMedia("(pointer: fine)").matches;
export function useFine() {
  return useSyncExternalStore(() => () => {}, finePointer, () => false);
}

export function Foot() {
  useLang();
  return (
    <p className="fine foot">
      {tx("You can play the game at")} <a href="https://wow.aethus.pl" target="_blank" rel="noopener noreferrer">wow.aethus.pl</a>, {tx("or join the game's official Discord server here:")} <a href="https://discord.com/invite/UzxaZuSAk" target="_blank" rel="noopener noreferrer">discord.com/invite/UzxaZuSAk</a>
    </p>
  );
}

function Roadmap({ cls, order, pos, onPick, onHot, onMove }: { cls: string; order: string[]; pos: number; onPick: (n: number) => void; onHot: (k: string | null) => void; onMove?: (from: number, to: number) => void }) {
  const fine = useFine();
  const [drag, setDrag] = useState<number | null>(null), [over, setOver] = useState<number | null>(null);
  const by = Object.fromEntries((TALENTS[cls] ?? []).flatMap((t) => t.list.map((x) => [x.key, x])));
  const seen: Record<string, number> = {}, all: Record<string, number> = {};
  for (const k of order) all[k] = (all[k] ?? 0) + 1;
  return (
    <ol className="road" aria-label={tx("Talent order")}>
      {order.map((k, i) => {
        const t = by[k], rank = (seen[k] = (seen[k] ?? 0) + 1);
        return (
          <li key={i} className={`${i < pos ? "done" : ""} ${i === pos - 1 ? "cur" : ""} ${over === i && drag !== i ? "over" : ""}`}
            draggable={!!onMove && fine} onDragStart={(e) => { setDrag(i); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(i)); }}
            onDragOver={(e) => { if (drag !== null) { e.preventDefault(); setOver(i); } }} onDragEnd={() => { setDrag(null); setOver(null); }}
            onDrop={(e) => { e.preventDefault(); if (drag !== null && drag !== i) onMove?.(drag, i); setDrag(null); setOver(null); }}>
            <button onClick={() => onPick(i + 1)} onMouseEnter={() => onHot(k)} onMouseLeave={() => onHot(null)} onFocus={() => onHot(k)} onBlur={() => onHot(null)} title={`${i + 1}. ${tx(t?.name ?? k)}${all[k] > 1 ? ` ${tf("(rank {r}/{max})", { r: rank, max: all[k] })}` : ""}`}>
              <Icon item={{ key: k, name: t?.name ?? k, ic: t?.ic ?? null }} size={34} />
              {all[k] > 1 && <span className="trank">{rank}</span>}
            </button>
            <small>{i + 1}</small>
          </li>
        );
      })}
    </ol>
  );
}

export function Talents({ build, cls, edit, tp, say, readOnly: ro0, compact }: { readOnly?: boolean; compact?: boolean; build: Build; cls: string; edit: (fn: (b: Build) => void) => void; tp: (item: Item, t: TipKind) => object; say: (m: string) => void }) {
  const [editing, setEditing] = useState(false);
  const readOnly = ro0 || (compact && !editing); // in the compact view the trees only show; Edit opens them
  const ranks = parseRanks(build.talent);
  const order = fullOrder(cls, ranks, parseOrder(build.talent));
  const total = order.length, path = parsePath(build.talent);
  const [hot, setHot] = useState<string | null>(null);
  const [at, setAt] = useState<number | null>(null); // null = all points spent (slider at the far right)
  const pos = at === null || at >= total ? total : at;
  const scrub = path && pos < total; // while the slider is behind, the tree only shows and editing is off
  const shown = scrub ? order.slice(0, pos).reduce<Record<string, number>>((r, k) => ({ ...r, [k]: (r[k] ?? 0) + 1 }), {}) : ranks;
  const go = (n: number) => setAt(n >= total ? null : Math.max(0, n));
  const set = (key: string, rank: number) => edit((b) => {
    const r = parseRanks(b.talent), o = fullOrder(cls, r, parseOrder(b.talent));
    if (rank > (r[key] ?? 0)) o.push(key); else { const i = o.lastIndexOf(key); if (i >= 0) o.splice(i, 1); }
    b.talent = packRanks({ ...r, [key]: rank }, o, parsePath(b.talent));
    syncGrants(b); // Rockbiter Initiation puts Rockbiter Weapon into the spells
  });
  const togglePath = () => edit((b) => { const r = parseRanks(b.talent); b.talent = packRanks(r, fullOrder(cls, r, parseOrder(b.talent)), !parsePath(b.talent)); });
  const move = (from: number, to: number) => edit((b) => { const r = parseRanks(b.talent), o = fullOrder(cls, r, parseOrder(b.talent)); o.splice(to, 0, ...o.splice(from, 1)); b.talent = packRanks(r, o, parsePath(b.talent)); });
  const trees = TALENTS[cls] ?? [];
  const reset = (keys?: string[]) => edit((b) => {
    const r = parseRanks(b.talent), o = fullOrder(cls, r, parseOrder(b.talent));
    const drop = new Set(keys ?? Object.keys(r));
    for (const k of drop) delete r[k];
    b.talent = packRanks(r, o.filter((k) => !drop.has(k)), parsePath(b.talent));
    syncGrants(b);
  });
  return (
    <section className={`talents ${compact ? "compact" : ""}`} aria-label={tx("Talents")}>
      {compact && <div className="thead"><h2>{tx("Talents")}</h2>{!ro0 && <button className={`btn gray sm ${editing ? "on" : ""}`} onClick={() => setEditing(!editing)}>{tx(editing ? "Done" : "Edit")}</button>}</div>}
      <p className="tpoints"><b>{total}</b> / {MAX_TALENT_POINTS} {tx("talent points")} {!readOnly && <button className="btn gray sm treset" disabled={!total} onClick={() => reset()}>{tx("Reset all")}</button>}{!readOnly && <label className="pathopt" title={tx("Show viewers the order you take the points in")}><input type="checkbox" checked={path} onChange={togglePath} /> {tx("Leveling path")}</label>}{!readOnly && path && <small className="dim pathhint">{tx("You can drag the talent icons at the bottom to change the order.")}</small>}</p>
      {path && total > 0 && (
        <div className="tprog">
          <button className="btn gray sm" disabled={pos <= 0} onClick={() => go(pos - 1)} aria-label={tx("Previous point")}>‹</button>
          <input type="range" min={0} max={total} step={1} value={pos} onChange={(e) => go(Number(e.target.value))} aria-label={tx("Talent points in the order they are taken")} />
          <button className="btn gray sm" disabled={!scrub} onClick={() => go(pos + 1)} aria-label={tx("Next point")}>›</button>
          <span className="dim">{tf("Point {n} / {total}", { n: pos, total })}</span>
        </div>
      )}
      <div className="trees">
        {trees.map((tr) => {
          const layout = treeLayout(cls, tr.name);
          return layout
            ? <TalentTree key={tr.name} cls={cls} total={totalRanks(shown)} tree={tr} layout={layout} ranks={shown} set={set} reset={() => reset(layout.cells.map((c) => c.key))} tp={tp} say={say} readOnly={readOnly || scrub} hot={hot} />
            : <div key={tr.name} className="tree"><h2>{tx(tr.name)}</h2><p className="soon">{tx("Layout coming.")}</p></div>;
        })}
      </div>
      {path && total > 0 && <Roadmap cls={cls} order={order} pos={pos} onPick={go} onHot={setHot} onMove={readOnly ? undefined : move} />}
    </section>
  );
}

// Public builds (server-side filtering and paging, /api/builds).
type GalItem = { id: string; name: string; class: string; spec: string | null; at: string; owner: string; tag: string; avg: number; count: number; views: number; old?: boolean };
export const fmtAvg = (avg: number) => avg.toFixed(1);
// publish time in the viewer's own time zone: 2026-11-02 14:35
const fmtAt = (iso: string) => { const d = new Date(iso); if (isNaN(+d)) return ""; const z = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`; };
export const fmtViews = (n: number) => tf(n === 1 ? "{n} view" : "{n} views", { n });

// Spell filter of the public builds: a small dropdown of the chosen class's spells, up to 6; a build must use all of them.
const MAX_SPELL_FILTER = 6;
function SpellFilter({ cls, value, onChange }: { cls: string; value: string[]; onChange: (v: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open]);
  const list = kindList("spell", cls);
  const full = value.length >= MAX_SPELL_FILTER;
  const toggle = (k: string) => onChange(value.includes(k) ? value.filter((x) => x !== k) : full ? value : [...value, k]);
  return (
    <div className="spellpick" ref={ref}>
      <button type="button" className="spellbtn" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
        {tx("Spells")}{value.length ? ` · ${value.length}/${MAX_SPELL_FILTER}` : ""} <span aria-hidden>▾</span>
      </button>
      {value.map((k) => { const it = list.find((x) => x.key === k); return it && (
        <button key={k} type="button" className="spellchip" title={tx(it.name)} aria-label={tx(it.name)} onClick={() => toggle(k)}><Icon item={it} size={22} /><span aria-hidden>×</span></button>
      ); })}
      {open && (
        <div className="spellmenu" role="listbox" aria-multiselectable="true">
          {list.map((it) => { const on = value.includes(it.key); return (
            <button key={it.key} type="button" role="option" aria-selected={on} className={on ? "on" : ""} disabled={!on && full} onClick={() => toggle(it.key)}>
              <Icon item={it} size={22} /><span>{tx(it.name)}</span>
            </button>
          ); })}
          {value.length > 0 && <button type="button" className="spellclear" onClick={() => onChange([])}>{tx("Clear")}</button>}
        </div>
      )}
    </div>
  );
}

function PublicBuilds() {
  const saved = useState(() => { try { return JSON.parse(sessionStorage.getItem("asb.galq") ?? "{}"); } catch { return {}; } })[0];
  const [cls, setCls] = useState<string>(saved.cls ?? "");
  const [spec, setSpec] = useState<string>(saved.spec ?? "");
  const [spells, setSpells] = useState<string[]>(Array.isArray(saved.spells) ? saved.spells : []);
  const [sort, setSort] = useState<"new" | "top" | "views">(saved.sort ?? "new");
  const [page, setPage] = useState<number>(saved.page ?? 1);
  const [text, setText] = useState<string>(saved.q ?? "");
  const [q, setQ] = useState<string>(saved.q ?? "");
  // coming back from a build page reopens the gallery where it was
  useEffect(() => { try { sessionStorage.setItem("asb.galq", JSON.stringify({ cls, spec, spells, sort, page, q })); } catch {} }, [cls, spec, spells, sort, page, q]);
  const [data, setData] = useState<{ featured: GalItem[]; items: GalItem[]; more: boolean; pages: number } | null>(null);
  const [err, setErr] = useState(false);
  const specs = (TALENTS[cls] ?? []).map((t) => ({ slug: treeSlug(t.name), name: t.name }));
  useEffect(() => {
    const h = setTimeout(() => { setQ((o) => { if (o !== text.trim()) setPage(1); return text.trim(); }); }, 300);
    return () => clearTimeout(h);
  }, [text]);
  useEffect(() => {
    let off = false;
    setData(null); setErr(false);
    fetch(`/asbuilder/api/builds?${new URLSearchParams({ class: cls, spec, sort, page: String(page), ...(spells.length ? { spells: spells.join(",") } : {}), ...(q ? { q } : {}), ...(galStamp() ? { t: galStamp() } : {}) })}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => { if (!off) setData(d); })
      .catch(() => { if (!off) setErr(true); });
    return () => { off = true; };
  }, [cls, spec, spells, sort, page, q]);
  const card = (b: GalItem, feat: boolean) => {
    const c = CLASSES.find((x) => x.key === b.class) ?? CLASSES[0];
    const sn = b.spec ? (TALENTS[c.key] ?? []).find((t) => treeSlug(t.name) === b.spec)?.name : "";
    return (
      <a key={b.id} className={"galcard" + (feat ? " feat" : "")} href={`/asbuilder/b/${b.id}`} style={{ ["--c" as string]: c.color }}>
        <Icon item={{ key: c.key, name: c.name, ic: c.ic }} size={36} />
        <span className="galtext">
          <b>{b.name}{b.old && <small className="oldtag">{oldLabel(c.key)}</small>}</b>
          <small>{tx(c.name)}{sn ? ` · ${tx(sn)}` : ""}</small>
          <small className="galuser">{b.owner}#{b.tag}</small>
        </span>
        <span className="galmeta" title={b.count ? tf("{avg} average from {n} ratings", { avg: fmtAvg(b.avg), n: b.count }) : tx("No ratings yet")}>
          {feat && <span className="feattag">{tx("Featured")}</span>}
          {b.count ? <b>★ {fmtAvg(b.avg)}</b> : <span>{tx("No ratings")}</span>}
          <span>{fmtViews(b.views)}</span>
          {!feat && <span>{fmtAt(b.at)}</span>}
        </span>
      </a>
    );
  };
  return (
    <section className="gal" aria-label={tx("Public builds")}>
      <div className="galbar">
        <select value={cls} onChange={(e) => { setCls(e.target.value); setSpec(""); setSpells([]); setPage(1); }} aria-label={tx("Class filter")}>
          <option value="">{tx("All classes")}</option>
          {CLASSES.map((c) => <option key={c.key} value={c.key}>{tx(c.name)}</option>)}
        </select>
        {cls && (
          <span className="seg" role="group" aria-label={tx("Talent tree filter")}>
            <button className={spec === "" ? "on" : ""} onClick={() => { setSpec(""); setPage(1); }}>{tx("All")}</button>
            {specs.map((t) => <button key={t.slug} className={spec === t.slug ? "on" : ""} onClick={() => { setSpec(t.slug); setPage(1); }}>{tx(t.name)}</button>)}
          </span>
        )}
        {cls && <SpellFilter cls={cls} value={spells} onChange={(v) => { setSpells(v); setPage(1); }} />}
        <select value={sort} onChange={(e) => { setSort(e.target.value as "new" | "top" | "views"); setPage(1); }} aria-label={tx("Sort")}>
          <option value="new">{tx("Newest")}</option>
          <option value="top">{tx("Top rated")}</option>
          <option value="views">{tx("Most viewed")}</option>
        </select>
        <input className="galsearch" type="search" maxLength={40} value={text} onChange={(e) => setText(e.target.value)} placeholder={tx("Search build or user")} aria-label={tx("Search builds by name or user")} />
        {(cls || spells.length || sort !== "new" || text) && <button className="btn ghost" onClick={() => { setCls(""); setSpec(""); setSpells([]); setSort("new"); setText(""); setQ(""); setPage(1); }}>{tx("Clear filters")}</button>}
      </div>
      {err ? <p className="soon">{tx("Could not load public builds.")}</p>
        : !data ? <p className="soon">{tx("Loading…")}</p>
        : !data.items.length && !data.featured.length ? <p className="soon">{tx("No public builds here yet. Builds shared by players will show up here.")}</p> : (
        <div className="galwrap">
          {data.featured.length > 0 && (
            <>
              <h3 className="galfeathead">{tx("Featured Builds")}</h3>
              <div className="galgrid featgrid" style={{ ["--rows" as string]: Math.ceil(data.featured.length / 4) }}>{data.featured.map((b) => card(b, true))}</div>
              <hr className="galsep" />
            </>
          )}
          <div className="galgrid" style={{ ["--rows" as string]: Math.ceil(data.items.length / 4) }}>{data.items.map((b) => card(b, false))}</div>
        </div>
      )}
      <div className="galpager">
        <button className="btn ghost sm" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label={tx("Previous")}>‹</button>
        <span className="dim">{tf("Page {n}", { n: page })} / {data?.pages ?? 1}</span>
        <button className="btn ghost sm" disabled={!data?.more} onClick={() => setPage(page + 1)} aria-label={tx("Next")}>›</button>
      </div>
    </section>
  );
}

export function Community() {
  return (
    <div className="comm">
      <p>{tx("Join the game's Discord, then jump in and play.")}</p>
      <div className="commbtns">
        <a className="btn sm dc" href="https://discord.com/invite/UzxaZuSAk" target="_blank" rel="noopener noreferrer">
          <img src="/asbuilder/discord.webp" alt="" width="18" height="13" />
          Discord
        </a>
        <a className="btn sm play" href="https://wow.aethus.pl" target="_blank" rel="noopener noreferrer">▶ {tx("Play")}</a>
      </div>
    </div>
  );
}

export default function Planner() {
  const fine = useFine();
  useLang();
  useEffect(restoreLang, []);
  const [builds, setBuilds] = useState<Build[]>([]);
  const [sel, setSel] = useState("");
  const [si, setSi] = useState(0);
  const [tab, setTab] = useState<Tab>("spell");
  const group: Group = tab === "legend" ? "amulet" : tab; // legendary amulets use the amulet slot
  const [mode, setModeState] = useState<Mode>("loadout");
  const setMode = (m: Mode) => { setModeState(m); try { sessionStorage.setItem("asb.mode", m); } catch {} };
  useEffect(() => { try { const m = sessionStorage.getItem("asb.mode") as Mode | null; if (m && ["loadout", "talents", "armory", "gallery"].includes(m)) setModeState(m); } catch {} }, []);
  const [tour, setTour] = useState(false);
  const [umenu, setUmenu] = useState(false);
  const dnd = useRef(""); // what is being dragged, e.g. "pal|spell|fireball" or "slot|spell|2"
  const [over, setOver] = useState("");
  const [loaded, setLoaded] = useState(false);
  const blank = useRef(newBuild(CLASSES[7].key));
  const [draft, setDraft] = useState<Build | null>(null);   // unsaved copy of the selected build (as in the addon)
  const [origin, setOrigin] = useState("");
  const { tipAt, tp, clearTip } = useTip();
  const [sync, setSync] = useState<Record<string, string>>({});
  const [tomb, setTomb] = useState<Record<string, number>>({});
  const [merge, setMerge] = useState<{ entries: ProfileEntry[]; items: MergeItem[]; same: number; siteNewer: number } | null>(null);
  const mdlg = useRef<HTMLDialogElement>(null);
  const [msg, setMsg] = useState("");
  const [code, setCode] = useState("");
  const [result, setResult] = useState("");
  const dlg = useRef<HTMLDialogElement>(null);
  const adlg = useRef<HTMLDialogElement>(null);
  const ndlg = useRef<HTMLDialogElement>(null);
  const [user, setUser] = useState<Me | null>(null);
  const [amode, setAmode] = useState<"create" | "recover" | "code">("create");
  const [aname, setAname] = useState("");
  const [acode, setAcode] = useState("");
  const [aerr, setAerr] = useState("");
  const [abusy, setAbusy] = useState(false);
  const [pubs, setPubs] = useState<Record<string, string>>({}); // local build id -> public id (from the server)

  // One profile per account in this browser (plus "guest"). Signed in, the account's shared builds and its private
  // cloud backup are merged in, so the same builds show up on any computer after signing in.
  const [owner, setOwner] = useState(""); // localStorage key of the profile on screen; "" until the first load
  const cloud = useRef(0); // version of the private backup this profile was last merged with / saved as
  const sent = useRef(""); // last profile body the backup accepted
  const retried = useRef(false); // one merge per failed backup save, so a lasting refusal can't loop
  const load = async (u: Me | null, refresh = false) => {
    const key = profileKey(u?.id);
    let list: Build[] = [];
    let local: Profile = { builds: [], sync: {}, tomb: {}, cloudVersion: 0 };
    let first = true; // without a saved profile (first visit) a starter build opens; a saved but empty profile stays empty
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? (u ? "null" : localStorage.getItem(STORE) ?? "null"));
      if (saved) { first = false; list = saved.builds ?? []; local = { ...local, sync: saved.sync ?? {}, tomb: saved.tomb ?? {}, cloudVersion: saved.cloudVersion ?? 0 }; }
      else if (!u) list = JSON.parse(localStorage.getItem(OLD_STORE) ?? "[]");
    } catch {}
    // a damaged saved profile must not leave the page stuck on "Loading..."
    try {
      list = list.filter((b) => b.stages?.length === 4).map((b) => ({ ...b, rev: b.rev ?? 1, talent: b.talent ?? "", fill: true, link: b.link ?? "", stages: b.stages.map((s) => ({ ...s, stats: s.stats ?? {}, picks: s.picks.map((p) => renamePick(b.cls, p)) })) }));
    } catch { list = []; }
    local.builds = list;
    let out = { builds: list, sync: local.sync, tomb: local.tomb, pubs: {} as Record<string, string> };
    cloud.current = local.cloudVersion ?? 0;
    if (u) {
      const get = (url: string) => fetch(url, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      const [mine, backup] = await Promise.all([get("/asbuilder/api/builds/mine"), get("/asbuilder/api/private")]) as [{ items: Publication[] } | null, Backup | null];
      if (mine && backup) {
        try {
          const h = hydrate(local, mine.items, backup);
          out = h;
          cloud.current = Math.max(cloud.current, backup.version);
          if (h.conflicts) setMsg(tx("Some builds differed between devices. Both copies were kept."));
        } catch { setMsg(tx("Could not load your saved builds. Showing this browser's copy.")); }
      } else setMsg(tx("Could not load your saved builds. Showing this browser's copy."));
    }
    if (first && !out.builds.length) out.builds = [newBuild(CLASSES[7].key)];
    sent.current = "";
    setOwner(key); setBuilds(out.builds); setSync(out.sync); setTomb(out.tomb); setPubs(out.pubs);
    if (refresh) return; // keep the open build and its unsaved changes
    setDraft(null);
    const want = new URLSearchParams(window.location.search).get("b");
    setSel((out.builds.find((b) => b.id === want) ?? out.builds[0])?.id ?? "");
  };
  // moves the builds of one local profile into another (guest drafts on sign-in, account builds on account deletion)
  const moveLocal = (from: string, to: string) => {
    try {
      const src = localStorage.getItem(from);
      if (src === null) return;
      const cur = JSON.parse(localStorage.getItem(to) ?? "null") ?? { builds: [], sync: {}, tomb: {} };
      localStorage.setItem(to, JSON.stringify(combineProfiles(cur, JSON.parse(src))));
      localStorage.removeItem(from);
    } catch { /* unreadable: left where it was */ }
  };
  const enter = async (u: Me) => {
    moveLocal(profileKey(), profileKey(u.id));
    mark(true); setUser(u);
    await load(u);
  };

  // session is read in the browser (the page stays static); an old-address visitor is first moved to the new address
  useEffect(() => {
    boot().then(async (leaving) => {
      if (leaving) return;
      let known = "";
      try { known = localStorage.getItem(ME) ?? ""; } catch {}
      const u: Me | null = known === "0" ? null : await fetch("/asbuilder/api/me", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (known !== "0") mark(!!u);
      if (u) setUser(u);
      await load(u);
      setOrigin(window.location.origin);
      setLoaded(true);
    });
  }, []);
  const openAuth = () => { setAmode("create"); setAerr(""); setAcode(""); adlg.current?.showModal(); };
  const authCall = async (url: string, body: object) => {
    setAbusy(true); setAerr("");
    try {
      let ts: string | null = "";
      if (url === "/asbuilder/api/account") { ts = await humanToken(); if (ts === null) { setAerr(tx(HUMAN_FAIL)); return null; } }
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(ts ? { ...body, ts } : body) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setAerr(d.error === "read_only" ? tx(READ_ONLY_MSG) : tx(d.error || "Something went wrong.")); return null; }
      return d as Me & { recovery?: string };
    } catch { setAerr(tx("Can't reach the server.")); return null; }
    finally { setAbusy(false); }
  };
  const createAccount = async () => {
    const d = await authCall("/asbuilder/api/account", { name: aname });
    if (!d) return;
    setAcode(d.recovery ?? ""); setAmode("code");
    await enter({ id: d.id, name: d.name, tag: d.tag });
  };
  const recoverAccount = async () => {
    const d = await authCall("/asbuilder/api/recover", { code: acode });
    if (!d) return;
    adlg.current?.close();
    await enter({ id: d.id, name: d.name, tag: d.tag });
    setMsg(tf("Signed in as {name}.", { name: `${d.name}#${d.tag}` }));
  };
  const skipAuth = () => { try { localStorage.setItem(SKIP, "1"); } catch {} adlg.current?.close(); };
  const logout = async () => {
    const r = await fetch("/asbuilder/api/logout", { method: "POST", headers: { "x-asb-owner": user?.id ?? "" } }).catch(() => null);
    if (!r?.ok) { setMsg(tx("Could not log out. Reload the page and try again.")); return; }
    mark(false); setUser(null); await load(null); setMsg(tx("Logged out."));
  };
  const deleteAccount = async () => {
    if (!window.confirm(tx("Delete your account? This can't be undone. Builds saved in this browser stay."))) return;
    const id = user?.id;
    const r = await fetch("/asbuilder/api/account", { method: "DELETE", headers: { "x-asb-owner": id ?? "" } }).catch(() => null);
    if (!r?.ok) { setMsg(tx("Could not delete the account.")); return; }
    mark(false); setUser(null);
    moveLocal(profileKey(id), profileKey());
    await load(null);
    setMsg(tx("Account deleted."));
  };

  useEffect(() => {
    if (!loaded || !owner) return;
    try { localStorage.setItem(owner, JSON.stringify({ builds, sync, tomb, cloudVersion: cloud.current })); } catch {}
  }, [builds, sync, tomb, owner, loaded]);
  // signed in: the profile is also kept as a private backup on the server (never shown in the gallery)
  useEffect(() => {
    if (!loaded || !user || owner !== profileKey(user.id)) return;
    const body = JSON.stringify({ builds, sync, tomb });
    if (body === sent.current) return;
    const t = setTimeout(async () => {
      const r = await fetch("/asbuilder/api/private", {
        method: "PUT", headers: { "Content-Type": "application/json", "x-asb-owner": user.id },
        body: `{"version":${cloud.current},"profile":${body}}`,
      }).catch(() => null);
      if (r?.ok) {
        retried.current = false;
        cloud.current = (await r.json()).version;
        sent.current = body;
        try { localStorage.setItem(owner, JSON.stringify({ builds, sync, tomb, cloudVersion: cloud.current })); } catch {}
      } else if (r?.status === 409 && !retried.current) { retried.current = true; await load(user, true); } // saved from another device meanwhile: merge, then this effect saves again
      else sent.current = body; // offline or refused: try again on the next change
    }, 2000);
    return () => clearTimeout(t);
  }, [builds, sync, tomb, owner, loaded, user]);
  useEffect(() => { if (loaded && !tourSeen()) setTour(true); }, [loaded]);
  // shortcuts: 1-4 pick the stage, Ctrl+S saves, Esc closes menus
  const keys = useRef<(e: KeyboardEvent) => void>(undefined);
  useEffect(() => {
    const h = (e: KeyboardEvent) => keys.current?.(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
  // the open build's own link stays in the address bar (selects it in the same browser only)
  useEffect(() => {
    if (loaded) window.history.replaceState(null, "", sel ? `?b=${sel}` : window.location.pathname);
  }, [loaded, sel]);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(""), 5000);
    return () => clearTimeout(t);
  }, [msg]);

  const saved = builds.find((b) => b.id === sel);
  const empty = !saved; // no build in the profile: the empty state shows; "blank" only keeps the types happy and is never drawn
  const build = draft && draft.id === sel ? draft : saved ?? blank.current;
  const sig = (b: Build) => JSON.stringify({ ...b, rev: 0, shared: false });
  const dirty = !!(saved && draft && draft.id === sel && sig(draft) !== sig(saved));
  const cls = CLASSES.find((c) => c.key === build?.cls) ?? CLASSES[0];
  const stage = build.stages[si] ?? build.stages[0];
  if (!loaded) return <main className="boot">{tx("Loading…")}</main>;

  // changes go to the draft; Save writes it to the saved build, Undo drops the draft
  const edit = (fn: (b: Build) => void) =>
    setDraft((prev) => { const c = structuredClone(prev && prev.id === sel ? prev : saved!); fn(c); return c; });
  const select = (id: string) => {
    if (id === sel) return;
    if (dirty) setMsg(tf("Unsaved changes to \"{name}\" were discarded.", { name: build.name }));
    setDraft(null); setSi(0); setSel(id);
  };
  const save = () => {
    if (!dirty || !draft) return;
    setBuilds((all) => all.map((b) => (b.id === draft.id ? { ...structuredClone(draft), rev: b.rev + 1, shared: b.shared } : b)));
    setDraft(null);
    setMsg(tf("Saved: {name}", { name: draft.name }));
    if (pubs[draft.id]) publish(draft, false); // saving a shared build also updates the copy on the server
  };
  const publish = async (b: Build, first: boolean) => {
    const ts = await humanToken();
    if (ts === null) { setMsg(tx(HUMAN_FAIL)); return; }
    const r = await fetch("/asbuilder/api/builds", { method: "POST", headers: { "Content-Type": "application/json", "x-asb-owner": user?.id ?? "" }, body: JSON.stringify({ uid: b.id, code: exportBuild(b), talent: b.talent, ...(ts ? { ts } : {}) }) }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    if (!r) { setMsg(tx("Can't reach the server.")); return; }
    if (r.status === 401) { mark(false); setUser(null); setMsg(tx("Sign in to share builds.")); openAuth(); return; }
    if (!r.ok) { setMsg(d.error === "read_only" ? tx(READ_ONLY_MSG) : tx(d.error || "Could not share the build.")); return; }
    touchGallery();
    setPubs((p) => ({ ...p, [b.id]: d.id }));
    setBuilds((all) => all.map((x) => (x.id === b.id && !x.shared ? { ...x, shared: true } : x)));
    setMsg(first ? tf(dirty ? "Shared (last saved version). Public link: {link}" : "Shared. Public link: {link}", { link: `${origin}/asbuilder/b/${d.id}` }) : tx("Public build updated."));
  };
  const unpublish = async (uid: string) => {
    const r = await fetch(`/asbuilder/api/builds/${pubs[uid]}`, { method: "DELETE", headers: { "x-asb-owner": user?.id ?? "" } }).catch(() => null);
    if (r?.status === 503) { setMsg(tx(READ_ONLY_MSG)); return false; }
    if (!r || (!r.ok && r.status !== 404)) { setMsg(tx("Could not stop sharing.")); return false; }
    touchGallery();
    setPubs((p) => { const n = { ...p }; delete n[uid]; return n; });
    setBuilds((all) => all.map((x) => (x.id === uid ? { ...x, shared: false } : x)));
    return true;
  };
  const undo = () => { setDraft(null); setMsg(tx("Changes undone.")); };
  const toggleShare = async () => {
    if (!saved) return;
    if (pubs[saved.id]) { if (await unpublish(saved.id)) setMsg(tx("Sharing stopped.")); return; }
    if (!user) { setMsg(tx("Sign in to share builds.")); openAuth(); return; }
    await publish(saved, true);
  };
  const pubLink = pubs[build.id] ? `${origin}/asbuilder/b/${pubs[build.id]}` : "";
  const editPicks = (fn: (picks: Pick[]) => void) => edit((b) => fn(b.stages[si].picks));

  // the class's own (visible) picks; hidden spells of another class do not count
  const shown = stage.picks.filter((p) => GROUP[p.t] !== "spell" || !!info(cls.key, p));
  const picks = picksOf(stage.picks, group, cls.key);
  const used = countGroup(shown, group);
  const find = (t: string, k: string) => stage.picks.find((p) => p.t === t && p.k === k);

  const toggle = (t: Pick["t"], key: string) =>
    editPicks((ps) => {
      const i = ps.findIndex((p) => p.t === t && p.k === key);
      if (i >= 0) { ps.splice(i, 1); return; }
      const p: Pick = { t, k: key, r: 0 };
      const view = ps.filter((x) => GROUP[x.t] !== "spell" || !!info(cls.key, x));
      if (fit(view, p)) ps.push(p);
    });
  const patch = (p: Pick, change: Partial<Pick>) =>
    editPicks((ps) => { const x = ps.find((y) => y.t === p.t && y.k === p.k); if (x) Object.assign(x, change); });
  const toggleBan = (p: Pick) =>
    editPicks((ps) => {
      const x = ps.find((y) => y.t === p.t && y.k === p.k);
      if (!x) return;
      if (x.ban) { x.ban = undefined; return; }
      if (countBans(ps) >= MAX_BAN) return;
      x.ban = true; x.r = 0; x.alt = undefined;
    });
  const toggleAlt = (p: Pick) =>
    editPicks((ps) => {
      const x = ps.find((y) => y.t === p.t && y.k === p.k);
      if (!x) return;
      const g = GROUP[x.t];
      if (x.alt) { if (countGroup(ps, g) - countAlts(ps, g) < MAIN[g]) x.alt = undefined; }
      else if (countAlts(ps, g) < ALTS[g]) x.alt = true;
    });
  const move = (p: Pick, d: -1 | 1) =>
    editPicks((ps) => {
      const mine = ps.filter((x) => picksOf([x], group, cls.key).length);
      const a = mine.findIndex((x) => x.t === p.t && x.k === p.k), b = a + d;
      if (b < 0 || b >= mine.length) return;
      const ia = ps.indexOf(mine[a]), ib = ps.indexOf(mine[b]);
      [ps[ia], ps[ib]] = [ps[ib], ps[ia]];
    });
  const remove = (p: Pick) => editPicks((ps) => { ps.splice(ps.findIndex((x) => x.t === p.t && x.k === p.k), 1); });
  // ---- drag & drop: palette icon -> slot, slot <-> slot (swap = priority order, left to right), slot -> palette (remove)
  const startDrag = (e: React.DragEvent, data: string) => { dnd.current = data; e.dataTransfer.setData("text/plain", data); e.dataTransfer.effectAllowed = "copyMove"; clearTip(); };
  const endDrag = () => { dnd.current = ""; setOver(""); };
  const placeAt = (g: Group, t: Pick["t"] | null, k: string, idx: number, from?: number) => editPicks((ps) => {
    const inGroup = (x: Pick) => picksOf([x], g, cls.key).length > 0;
    let moved: Pick | undefined;
    if (from === undefined) {
      moved = ps.find((x) => x.t === t && x.k === k);
      if (!moved) {
        moved = { t: t!, k, r: 0 };
        const view = ps.filter((x) => GROUP[x.t] !== "spell" || !!info(cls.key, x));
        if (!fit(view, moved)) return;
        ps.push(moved);
      }
    }
    const order = ps.filter(inGroup);
    if (from !== undefined) {
      const j = Math.min(idx, order.length - 1);
      if (!order[from] || from === j) return;
      [order[from], order[j]] = [order[j], order[from]];
    } else {
      order.splice(order.indexOf(moved!), 1);
      order.splice(Math.min(idx, order.length), 0, moved!);
    }
    ps.map((x, i) => (inGroup(x) ? i : -1)).filter((i) => i >= 0).forEach((pi, n) => { ps[pi] = order[n]; });
    if (g !== "spell") order.forEach((x, n) => { if (!x.ban) x.alt = n >= MAIN[g] ? true : undefined; }); // slots past the main ones are the alternatives
  });
  const dropSlot = (g: Group, idx: number) => {
    const [kind, a, b] = dnd.current.split("|");
    endDrag();
    if (kind === "pal" && GROUP[a as Kind] === g) placeAt(g, a as Pick["t"], b, idx);
    else if (kind === "slot" && a === g) placeAt(g, null, "", idx, Number(b));
  };
  const dropRemove = () => {
    const [kind, a, b] = dnd.current.split("|");
    endDrag();
    if (kind !== "slot") return;
    editPicks((ps) => { const mine = ps.filter((x) => picksOf([x], a as Group, cls.key).length); const x = mine[Number(b)]; if (x) ps.splice(ps.indexOf(x), 1); });
  };
  const copyPrev = () => edit((b) => { if (si > 0) { b.stages[si].picks = structuredClone(b.stages[si - 1].picks); } });

  // clone of the selected build: new id, rev 1, same content and talents
  const cloneBuild = () => {
    const c = structuredClone(build);
    c.id = newBuild(cls.key).id; c.rev = 1; c.name = `${build.name} (copy)`;
    setBuilds((all) => [...all, c]); select(c.id);
  };
  const addBuild = () => {
    const b = newBuild(cls.key);
    setBuilds((all) => [...all, b]); select(b.id);
  };
  const delBuild = () => {
    if (!confirm(tf("Delete \"{name}\"?", { name: build.name }))) return;
    // local delete never waits on (or depends on) the server; only a build THIS user published is ever unpublished
    if (pubs[build.id]) unpublish(build.id).catch(() => {});
    setTomb((t) => ({ ...t, [build.id]: (saved?.rev ?? build.rev) + 1 }));
    const rest = builds.filter((b) => b.id !== sel);
    setBuilds(rest); setDraft(null); setSi(0); setSel(rest[0]?.id ?? ""); // the last build can be deleted too: the list stays empty
  };

  const copyCode = async () => {
    const c = exportBuild(build);
    setMsg((await copyText(c)) ? tf("Code copied ({n} characters). Paste it into the addon's import box.", { n: c.length }) : tx("Could not reach the clipboard."));
  };
  const openImport = () => { setCode(""); setResult(""); dlg.current?.showModal(); };
  const pasteClipboard = async () => {
    try { setCode(await navigator.clipboard.readText()); setResult(""); } catch { setResult(tx("The browser did not allow clipboard access. Paste with Ctrl+V instead.")); }
  };
  const copyProfile = async () => {
    const c = exportProfile(builds, tomb);
    const ok = await copyText(c);
    if (ok) setSync(Object.fromEntries(builds.map((b) => [b.id, fingerprint(b)]))); // oyunla ortak durum
    setMsg(ok ? tf("Profile copied ({n} builds, {kb} KB). Paste it into the addon's import box.", { n: builds.length, kb: Math.ceil(c.length / 1000) }) : tx("Could not reach the clipboard."));
  };
  const finishMerge = (m: NonNullable<typeof merge>) => {
    const out = apply({ builds, sync, tomb }, m.items, m.entries);
    setBuilds(out.builds); setSync(out.sync); setTomb(out.tomb);
    setDraft(null);
    if (!out.builds.some((b) => b.id === sel)) { setSel(out.builds[0]?.id ?? ""); setSi(0); }
    setMerge(null); mdlg.current?.close(); dlg.current?.close();
  };
  const doImport = () => {
    if (/^\s*ASBP:/.test(code)) {
      const r = importProfile(code);
      if ("error" in r) { setResult(tx(r.error)); return; }
      const pl = plan({ builds, sync, tomb }, r.entries);
      const m = { entries: r.entries, ...pl };
      if (!pl.items.length) { finishMerge(m); setMsg(pl.siteNewer ? tf("Profile is up to date ({same} builds the same, {newer} newer here).", { same: pl.same, newer: pl.siteNewer }) : tf("Profile is up to date ({same} builds the same).", { same: pl.same })); return; }
      setMerge(m); dlg.current?.close(); mdlg.current?.showModal();
      return;
    }
    const r = importBuild(code, true);
    if ("error" in r) { setResult(tx(r.error)); return; }
    setBuilds((all) => [...all, r.build]); select(r.build.id);
    const warns = [r.warn && tx(r.warn), r.skipped && tf("Missing jewelry: {n} pick(s) are not in this game version and were skipped.", { n: r.skipped })].filter(Boolean);
    if (warns.length) setTimeout(() => alert(warns.join("\n\n")), 50);
    setMsg(r.skipped ? tf("Added \"{name}\", {n} pick(s) skipped (not in this game version).", { name: r.build.name, n: r.skipped }) : tf("Added \"{name}\".", { name: r.build.name }));
    dlg.current?.close();
  };

  const slotsOf = (g: Group) => {
    const mine = picksOf(stage.picks, g, cls.key); // banished spells keep their slot (drawn with a cross)
    return Array.from({ length: MAX[g] }, (_, i) => mine[i]);
  };
  const label = GROUPS.find((g) => g.group === group)!.label;
  keys.current = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); save(); return; }
    const t = e.target as HTMLElement;
    if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || document.querySelector("dialog[open]")) return;
    if (/^[1-4]$/.test(e.key) && mode === "loadout") setSi(Number(e.key) - 1);
  };

  const modes: { m: Mode; text: string }[] = [
    { m: "loadout", text: "Loadout" }, { m: "talents", text: "Talents" }, { m: "armory", text: "Armory" },
  ];
  const stageCtl = mode === "loadout" && !empty && (
    <div className="stagectl">
      <div className="seg" role="tablist" aria-label={tx("Stages")}>
        {build.stages.map((s, i) => (
          <button key={i} role="tab" aria-selected={i === si} className={i === si ? "on" : ""} onClick={() => setSi(i)} title={`${tx(s.name)} (${i + 1})`}>
            <kbd>{i + 1}</kbd>{tx(s.name)}
          </button>
        ))}
      </div>
      <input className="stname" value={stage.name} aria-label={tx("Rename stage")} title={tx("Rename stage")} onChange={(e) => edit((b) => { b.stages[si].name = e.target.value; })} />
      <button className="btn ghost sm" disabled={si === 0} onClick={copyPrev} title={tx("Copy the previous stage's picks into this one")}>{tx("Copy previous")}</button>
    </div>
  );

  return (
    <div className="app" data-mode={empty ? "empty" : mode} style={{ ["--cls" as string]: cls.color }}>
      <aside className="side" aria-label={tx("Your builds")}>
        <a className="sidelogo" href="/asbuilder"><img className="logo" src="/asbuilder/logo.webp" alt="ASBuilder" /></a>
        <div className="sidebody">
        <div className="sidehead"><h2>{tx("Your builds")}</h2><span className="dim">{builds.length}</span></div>
        <ul className="blist">
          {builds.map((b) => {
            const shown = b.id === sel ? build : b;
            const c = CLASSES.find((x) => x.key === shown.cls)!;
            return (
              <li key={b.id}>
                <button className={`${b.id === sel ? "on" : ""} ${b.shared ? "shared" : ""}`} onClick={() => { select(b.id); if (mode === "gallery") setMode("loadout"); }} style={{ ["--c" as string]: c.color }}>
                  <Icon item={{ key: c.key, name: c.name, ic: c.ic }} size={30} />
                  <span><b>{tx(shown.name) || tx("Untitled")}{b.id === sel && dirty ? " *" : ""}</b><small>{tx(c.name)}{b.shared ? ` · ${tx("Sharing with public")}` : ""}</small>{isOldBuild(shown) && <small className="oldtag">{oldLabel(c.key)}</small>}</span>
                </button>
              </li>
            );
          })}
          {!builds.length && <li className="dim pad">{tx("You don't have any builds yet. Create one to get started.")}</li>}
        </ul>
        <div className="sidefoot">
          <div className="sidefoot2">
            <button className="btn primary" onClick={() => { addBuild(); setMode("loadout"); }}>+ {tx("New build")}</button>
            <button className="btn danger" disabled={empty} onClick={delBuild} title={empty ? "" : `${tx("Delete")} "${build.name}"`}>{tx("Delete")}</button>
          </div>
          <div className="sidetools">
            <button className="btn sm" disabled={empty} onClick={cloneBuild}>{tx("Copy")}</button>
            <button className="btn sm" onClick={openImport}>{tx("Import code")}</button>
            <button className="btn sm wide2" disabled={!builds.length} onClick={copyProfile}>{tx("Copy whole profile")}</button>
            {transferEnabled && <button className="btn sm wide2" onClick={startTransfer} title={tx("Bring your account and builds from asbuilds.app (open this in the browser you used there)")}>{tx("Restore from asbuilds.app")}</button>}
            <a className="btn sm gh wide2" href="https://github.com/cadoky/ASBuilder/releases/latest" target="_blank" rel="noopener noreferrer" title={tx("Download the latest ASBuilder addon from GitHub")}>
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="currentColor"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0016 8c0-4.42-3.58-8-8-8z" /></svg>
              {tx("Get Addon")}
            </a>
          </div>
        </div>
        </div>
        <p className="fine">{tx("Builds live in this browser. Not affiliated with Blizzard Entertainment; icons and UI art are theirs.")}</p>
      </aside>
      <div className="col">
      <header className="top">
        <div className="toprow">
        {!empty && (
          <div className="namebox">
            <input className="name" value={build.name} onChange={(e) => edit((b) => { b.name = e.target.value; })} aria-label={tx("Build name")} />
            {isOldBuild(build) && <span className="oldtag" role="status">{oldLabel(cls.key)}</span>}
            <label className="clsbox" style={{ ["--cc" as string]: cls.color }}>
              <Icon item={{ key: cls.key, name: cls.name, ic: cls.ic }} size={22} />
              <select value={build.cls} onChange={(e) => edit((b) => { b.cls = e.target.value; delete b.armory; b.talent = ""; b.stages.forEach((s) => { s.picks = s.picks.filter((p) => p.t !== "spell" && p.t !== "legend"); }); })} aria-label={tx("Class")}>
                {CLASSES.map((c) => <option key={c.key} value={c.key}>{tx(c.name)}</option>)}
              </select>
            </label>
          </div>
        )}
        {pubLink && !empty && (
          <button className="pubchip" onClick={async () => setMsg((await copyText(pubLink)) ? tx("Public link copied.") : tx("Could not reach the clipboard."))} title={tx("Copy the public link")}>
            {tf("Share Build: {link}", { link: pubLink })}
          </button>
        )}
        <span className="spacer" />
        {!empty && (
          <div className="acts">
            {dirty && <span className="unsaved" title={tx("Unsaved changes")}><i /> {tx("Unsaved changes")}</span>}
            <button className="btn ghost" disabled={!dirty} onClick={undo} title={tx("Throw away the changes since the last save")}>{tx("Undo")}</button>
            <button className="btn primary" disabled={!dirty} onClick={save} title="Ctrl+S">{tx(dirty ? "Save" : "Saved")}</button>
            <button className={`btn share ${pubs[build.id] ? "on" : ""}`} onClick={toggleShare}>{tx(pubs[build.id] ? "Stop sharing" : "Share publicly")}</button>
            <button className="btn" onClick={copyCode} title={tx("Copy the build code for the addon")}>{tx("Copy code")}</button>
          </div>
        )}
        <button className="btn ghost icon" onClick={() => setTour(true)} aria-label={tx("How it works")} title={tx("How it works")}>?</button>
        <LangSelect />
        {user ? <span className="umenu"><button className="who" aria-haspopup="menu" aria-expanded={umenu} onClick={() => setUmenu((v) => !v)}>{user.name}<small>#{user.tag}</small><i className="chev" /></button>
          {umenu && <><span className="uback" onClick={() => setUmenu(false)} /><div className="upop" role="menu">
            <a role="menuitem" href={profileHref(user.name, user.tag)}>{tx("Profile")}</a>
            <button role="menuitem" className="danger" onClick={() => { setUmenu(false); deleteAccount(); }}>{tx("Delete Account")}</button>
            <hr />
            <button role="menuitem" onClick={() => { setUmenu(false); logout(); }}>{tx("Log out")}</button>
          </div></>}</span> : <button className="btn" onClick={openAuth}>{tx("Sign in")}</button>}
        </div>
        <div className="tabrow">
        <nav className="modes" aria-label={tx("View")}>
          {!empty && modes.map(({ m, text }) => <button key={m} className={mode === m ? "on" : ""} onClick={() => setMode(m)}>{tx(text)}</button>)}
          <button className={mode === "gallery" ? "on" : ""} onClick={() => setMode("gallery")}>{tx("Public builds")}</button>
        </nav>
          <span className="spacer" />
          {mode === "gallery" ? <a className="featapply" href="https://forms.gle/CaLF3c7ZcL9amLN7A" target="_blank" rel="noopener noreferrer">{tx("Apply to be Featured")}</a> : stageCtl}
        </div>
      </header>

      {msg && <p className="toast" role="status">{tx(msg)}</p>}
      <main className={`view v-${empty ? "empty" : mode}`}>
        {mode === "gallery" ? <PublicBuilds /> : empty ? (
          <section className="nobuild">
            <h2>{tx("You don't have any builds yet. Create one to get started.")}</h2>
            <ol className="steps">
              <li><b>1</b><span>{tx("Pick your class")}</span></li>
              <li><b>2</b><span>{tx("Click spells, rings, trinkets and amulets for each stage")}</span></li>
              <li><b>3</b><span>{tx("Spend talent points, then copy the code into the addon")}</span></li>
            </ol>
            <button className="btn primary big" onClick={addBuild}>{tx("New build")}</button>
          </section>
        ) : mode === "loadout" ? (
          <>
            <div className="loadout">
              <aside className="ov" aria-label={tx("Overview")}>
                {GROUPS.map(({ group: g, label: l }) => (
                  <section key={g} data-g={g} className={`ovcard ${group === g ? "on" : ""}`}
                    onDragOver={(e) => { if (dnd.current) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); dropSlot(g, 99); }}>
                    <button className="ovhead" onClick={() => setTab(g)}><h3>{tx(l)}</h3><span>{countGroup(shown, g)}/{MAX[g]}</span></button>
                    <div className="ovslots">
                      {slotsOf(g).map((p, i) => {
                        const it = p && info(cls.key, p);
                        return (
                          <button key={i} draggable={!!it && fine} onDragStart={(e) => startDrag(e, `slot|${g}|${i}`)} onDragEnd={endDrag}
                            onDragOver={(e) => { if (dnd.current) { e.preventDefault(); e.stopPropagation(); setOver(`${g}${i}`); } }}
                            onDrop={(e) => { e.preventDefault(); e.stopPropagation(); dropSlot(g, i); }}
                            className={`slot ${over === `${g}${i}` ? "over" : ""} ${p ? "full" : ""} ${p?.ban ? "ban" : ""} ${p?.alt ? "alt" : ""} ${i >= MAIN[g] ? "extra" : ""}`}
                            title={it ? undefined : tx(i >= MAIN[g] ? "Alternative" : "Empty")} {...(it && p ? tp(it, p.t) : {})} onClick={() => setTab(g)}>
                            {g === "spell" && <i className="slotn" title={tx("Priority")}>{i + 1}</i>}
                            {it ? <><Icon item={it} size={36} /><Badge item={it} /></> : <span className="plus" aria-hidden>{i >= MAIN[g] ? "alt" : "+"}</span>}
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ))}
                <Community />
              </aside>

              <section className="detail" aria-label={tx(label)}>
                <div className="listhead">
                  <h2>{tf("{group} in {stage}", { group: tx(label), stage: tx(stage.name) })}</h2>
                  <span className="count">{group === "spell" && <span style={{ marginRight: ".75rem" }}>{tx("Please list spells for upgrade priority")}</span>}{used}/{MAX[group]}{group === "spell" ? ` · ${tf("banish {n}/{max}", { n: countBans(shown), max: MAX_BAN })}` : ""}</span>
                </div>
                <div className="rows">
                  {picks.length === 0 && (
                    <p className="empty">{tx("Click icons on the right to add them.")}<br /><small>{tx(group === "spell" ? "Banish removes a spell from your level-up offers." : "Main items are worn first; Alt items are swapped in later.")}</small></p>
                  )}
                  {picks.map((p) => {
                    const it = info(cls.key, p)!;
                    const spell = p.t === "spell";
                    return (
                      <div key={p.t + p.k} className={`row ${p.ban ? "ban" : ""} ${p.alt ? "alt" : ""}`}>
                        <span className="iconwrap" {...tp(it, p.t)}><Icon item={it} size={34} /><Badge item={it} /></span>
                        <div className="info" {...tp(it, p.t)}>
                          <b className={it.rarity ? "q-" + it.rarity.toLowerCase() : ""}>{tx(it.name)}</b>
                          <small>{spell ? (it.legend ? tf("Legendary: {name}", { name: tx(it.legend) }) : "") : p.t === "legend" ? tf("Remakes {name}", { name: tx(it.spell ?? "") }) : tx(statText(it))}</small>
                        </div>
                        {!p.ban && p.t !== "legend" && (
                          <label className="target">
                            <span>{tx(spell ? "Rank" : "Target")}</span>
                            <input inputMode="decimal" placeholder={spell ? "max" : "-"} value={p.r || ""}
                              onChange={(e) => { const v = Number(e.target.value.replace(",", ".")); patch(p, { r: isFinite(v) && v > 0 ? v : 0 }); }} />
                          </label>
                        )}
                        {p.t === "amulet" && hasSecondTarget(it) && (
                          <label className="target">
                            <span>{tx("2nd")}</span>
                            <input inputMode="decimal" placeholder="-" value={p.r2 || ""}
                              onChange={(e) => { const v = Number(e.target.value.replace(",", ".")); patch(p, { r2: isFinite(v) && v > 0 ? v : undefined }); }} />
                          </label>
                        )}
                        {spell ? (
                          <button className={`btn sm ${p.ban ? "danger" : "ghost"}`} disabled={!p.ban && countBans(shown) >= MAX_BAN} onClick={() => toggleBan(p)}>{tx(p.ban ? "Banished" : "Banish")}</button>
                        ) : (
                          <button className={`btn sm ${p.alt ? "alt" : "ghost"}`} onClick={() => toggleAlt(p)}>{tx(p.alt ? "Alt" : "Main")}</button>
                        )}
                        <span className="rowact">
                          <button className="btn ghost sm icon" aria-label={tx("Move up")} onClick={() => move(p, -1)}>↑</button>
                          <button className="btn ghost sm icon" aria-label={tx("Move down")} onClick={() => move(p, 1)}>↓</button>
                          <button className="btn ghost sm icon" aria-label={tx("Remove")} onClick={() => remove(p)}>✕</button>
                        </span>
                      </div>
                    );
                  })}
                </div>
              <div className="sidecard">
                <label className="note">
                  <h2>{tx("Notes")} <small className="dim">{Array.from(noteOf(build)).length}/{NOTE_MAX}</small></h2>
                  <textarea maxLength={NOTE_MAX} value={noteOf(build)} placeholder={tx("Talent plan, when to swap pieces, anything.")} onChange={(e) => edit((b) => { setNote(b, e.target.value); })} />
                </label>
                <label className="note link">
                  <span><b>{tx("Image link")}</b></span>
                  <input className="linkin" value={build.link} placeholder="https://" onChange={(e) => edit((b) => { b.link = e.target.value.replace(/\s/g, ""); })} />
                </label>
              </div>
              </section>

              <section className="pal" aria-label={tx("Pick items")} onDragOver={(e) => { if (dnd.current.startsWith("slot")) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); dropRemove(); }}>
                <div className="seg wrapseg">
                  {TABS.map(({ tab: t, label: l }) => <button key={t} className={t === tab ? "on" : ""} onClick={() => setTab(t)}>{tx(l)}</button>)}
                </div>
                <div className="grid">
                  {palette(tab, cls.key).map(({ t, item }) => {
                    const p = find(t, item.key);
                    return (
                      <button key={t + item.key} draggable={fine} {...tp(item, t)} onDragStart={(e) => startDrag(e, `pal|${t}|${item.key}`)} onDragEnd={endDrag} onClick={() => toggle(t, item.key)}
                        aria-pressed={!!p} aria-label={tx(item.name)}
                        className={`cell ${p ? "picked" : ""} ${p?.ban ? "ban" : ""} ${item.rarity ? "r-" + item.rarity.toLowerCase() : ""}`}>
                        <Icon item={item} size={50} />
                        <Badge item={item} />
                      </button>
                    );
                  })}
                </div>
              <div className="sidecard">
                <h3>{tf("Recommended stats for {stage}", { stage: tx(stage.name) })}</h3>
                <div className="statgrid">
                  {STAT_KEYS.map((k) => (
                    <label key={k}>
                      <span>{tx(STAT_LABEL[k])}</span>
                      <input inputMode="decimal" placeholder={STAT_UNIT[k] ?? "%"} value={stage.stats[k] ?? ""}
                        onChange={(e) => edit((b) => {
                          const v = e.target.value.trim().replace(",", ".");
                          if (v === "" || !isFinite(Number(v))) delete b.stages[si].stats[k]; else b.stages[si].stats[k] = Number(v);
                        })} />
                    </label>
                  ))}
                </div>
              </div>
              </section>
            </div>
          </>
        ) : mode === "talents" ? (
          <Talents build={build} cls={cls.key} edit={edit} tp={tp} say={setMsg} />
        ) : mode === "armory" ? (
          <ArmoryPanel build={build} edit={edit} />
        ) : null}
      </main>

      </div>

      {tipAt && <TipBox tip={tipAt} cls={cls.name} />}

      <Tour open={tour} onClose={() => setTour(false)} />

      <dialog ref={dlg} className="dlg" onClick={(e) => { if (e.target === dlg.current) dlg.current?.close(); }}>
        <h2>{tx("Import code")}</h2>
        <p>Paste a build code (ASB2) to add it as a new build, or a whole-profile code (ASBP) to merge it.</p>
        <textarea rows={6} value={code} onChange={(e) => { setCode(e.target.value); setResult(""); }} placeholder="ASB2:… or ASBP:…" aria-label={tx("Code")} />
        {result && <p className="err" role="alert">{tx(result)}</p>}
        <div className="dlgbtn">
          <button className="btn" onClick={pasteClipboard}>{tx("Paste from clipboard")}</button>
          <button className="btn primary" disabled={!code.trim()} onClick={doImport}>{tx("Import")}</button>
          <button className="btn" onClick={() => dlg.current?.close()}>{tx("Cancel")}</button>
        </div>
      </dialog>

      <dialog ref={ndlg} className="dlg" onClick={(e) => { if (e.target === ndlg.current) ndlg.current?.close(); }}>
        <h2>{tx("Please Update Your Addon for New Shaman Update")}</h2>
        <div className="dlgbtn"><button className="btn primary" autoFocus onClick={() => ndlg.current?.close()}>{tx("OK")}</button></div>
      </dialog>

      <dialog ref={adlg} className="dlg" onCancel={(e) => { if (amode === "code") e.preventDefault(); }}>
        {amode === "code" ? (
          <>
            <h2>{tx("Save your recovery code")}</h2>
            <p>{tf("Welcome, {name}. This code is shown only once. Keep it somewhere safe: it is the only way to open your account on another device.", { name: `${user?.name}#${user?.tag}` })}</p>
            <p className="rcode">{acode}</p>
            <div className="dlgbtn">
              <button className="btn" onClick={() => navigator.clipboard.writeText(acode).then(() => setMsg(tx("Recovery code copied.")), () => setMsg(tx("Copy failed. Select the code and copy it by hand.")))}>{tx("Copy")}</button>
              <button className="btn primary" onClick={() => { setAcode(""); adlg.current?.close(); }}>{tx("I saved it")}</button>
            </div>
          </>
        ) : amode === "recover" ? (
          <>
            <h2>{tx("Recovery code")}</h2>
            <p>{tx("Enter the recovery code you got when you created your account.")}</p>
            <input className="dinput" value={acode} maxLength={40} placeholder="XXXX-XXXX-XXXX-XXXX" aria-label={tx("Recovery code")} autoFocus
              onChange={(e) => { setAcode(e.target.value); setAerr(""); }} onKeyDown={(e) => { if (e.key === "Enter" && acode.trim() && !abusy) recoverAccount(); }} />
            {aerr && <p className="err" role="alert">{aerr}</p>}
            <div className="dlgbtn">
              <button className="btn primary" disabled={abusy || !acode.trim()} onClick={recoverAccount}>{tx("Sign in")}</button>
              <button className="btn" onClick={() => { setAmode("create"); setAerr(""); }}>{tx("Back")}</button>
            </div>
          </>
        ) : (
          <>
            <h2>{tx("Pick a name")}</h2>
            <p>{tx("An account lets you share builds publicly. No email, no password: you get a name like Name#1234 and a recovery code. The planner works without one.")}</p>
            <input className="dinput" value={aname} maxLength={20} placeholder={tx("Your name")} aria-label={tx("User name")} autoFocus
              onChange={(e) => { setAname(e.target.value); setAerr(""); }} onKeyDown={(e) => { if (e.key === "Enter" && aname.trim() && !abusy) createAccount(); }} />
            {aerr && <p className="err" role="alert">{aerr}</p>}
            <div className="dlgbtn">
              <button className="btn primary" disabled={abusy || aname.trim().length < 2} onClick={createAccount}>{tx("Create")}</button>
              <button className="btn" onClick={() => { setAmode("recover"); setAerr(""); }}>{tx("I have a recovery code")}</button>
              <button className="btn gray" onClick={skipAuth}>{tx("Skip")}</button>
            </div>
          </>
        )}
      </dialog>

      <dialog ref={mdlg} className="dlg wide" onCancel={() => setMerge(null)}>
        <h2>{tx("Merge with the game")}</h2>
        {merge && (
          <>
            <p>{merge.siteNewer ? tf("{n} build(s) need a look. {same} are the same, {newer} are newer here and stay as they are.", { n: merge.items.length, same: merge.same, newer: merge.siteNewer }) : tf("{n} build(s) need a look. {same} are the same.", { n: merge.items.length, same: merge.same })}</p>
            <ul className="mlist">
              {merge.items.map((it, n) => {
                const b = (it.entry.build ?? it.local)!;
                const diff = it.local && it.entry.build ? diffBuilds(it.local, it.entry.build) : [];
                return (
                  <li key={it.id} className={it.choice ? "" : "ask"}>
                    <div className="mhead">
                      <b>{b.name}</b>
                      <small>{tx(CLASSES.find((c) => c.key === b.cls)?.name ?? "")} · {tx(KIND_LABEL[it.kind])}</small>
                    </div>
                    {it.note && <small className="mnote">{tx(it.note)}</small>}
                    {diff.length > 0 && (
                      <details><summary>{tx("What differs (mine / the game's)")}</summary><ul>{diff.map((d) => <li key={d}>{tx(d)}</li>)}</ul></details>
                    )}
                    <div className="opts" role="group" aria-label={b.name}>
                      {it.options.map((o) => (
                        <button
                          key={o} className={`btn sm ${it.choice === o ? "on" : ""}`} aria-pressed={it.choice === o}
                          onClick={() => setMerge((m) => m && { ...m, items: m.items.map((x, i) => (i === n ? { ...x, choice: o } : x)) })}
                        >{tx(CHOICE_LABEL[o])}</button>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="dlgbtn">
              <button className="btn primary" disabled={!ready(merge.items)} onClick={() => { const n = merge.items.length; finishMerge(merge); setMsg(tf("Merged {n} build(s).", { n })); }}>
                {tx(ready(merge.items) ? "Apply" : "Choose for each build")}
              </button>
              <button className="btn" onClick={() => { setMerge(null); mdlg.current?.close(); }}>{tx("Cancel")}</button>
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}
