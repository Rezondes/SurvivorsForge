"use client";

import { useEffect, useState } from "react";
import { READ_ONLY_MSG } from "@/turnstile";
import { LangSelect, restoreLang, tf, tx, useLang } from "@/i18n";
import { ArmoryView, Community, Badge, Icon, Talents, TipBox, fmtAvg, fmtViews, touchGallery, useTip } from "../../Planner";
import { CLASSES, GROUPS, newBuild, oldLabel, type Build, STAT_KEYS, STAT_LABEL, STAT_UNIT, info, noteOf, parseRanks, picksOf, safeHref, statText, totalRanks } from "@/lib";

// Read-only public build page, same shell as the planner: logo + author card on the left, one screen of content on the right.
// Everything from the author is rendered as plain text (React escapes it); only an https link becomes clickable.

type Rating = { avg: number; count: number; mine: number | null; signedIn: boolean; own: boolean };
export default function View({ id, avg, count, views, signedIn, own, mine, build, code, owner, ownerHref, date, old }: {
  old?: boolean; ownerHref: string; id: string; avg: number; count: number; views: number; signedIn: boolean; own: boolean; mine: number | null; build: Build; code: string; owner: string; date: string;
}) {
  useLang();
  useEffect(restoreLang, []);
  const [rt, setRt] = useState<Rating>({ avg, count, mine, signedIn, own });
  const [vw, setVw] = useState(views);
  // count one view per build per tab session (the cached page cannot count by itself)
  useEffect(() => {
    const key = `asb.v.${id}`;
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, "1"); } catch { /* counts every open then */ }
    fetch(`/asbuilder/api/builds/${id}/view`, { method: "POST" }).then((r) => (r.ok ? r.json() : null)).then((d) => { if (d) setVw(d.views); }).catch(() => {});
  }, [id]);
  const vote = async (n: number) => {
    const same = rt.mine === n;
    const r = await fetch(`/asbuilder/api/builds/${id}/rating`, {
      method: same ? "DELETE" : "PUT", headers: { "Content-Type": "application/json" }, body: same ? undefined : JSON.stringify({ stars: n }),
    }).catch(() => null);
    if (r?.ok) { touchGallery(); setRt(await r.json()); } else setMsg(tx(r?.status === 503 ? READ_ONLY_MSG : r?.status === 429 ? "Too many votes. Try again later." : "Could not save your rating."));
  };
  const cls = CLASSES.find((c) => c.key === build.cls) ?? CLASSES[0];
  const [si, setSi] = useState(() => Math.max(0, build.stages.findIndex((s) => s.picks.length)));
  const stage = build.stages[si];
  const note = noteOf(build);
  const [hover, setHover] = useState(0);
  const [msg, setMsg] = useState("");
  const { tipAt, tp } = useTip();
  const hasTalents = totalRanks(parseRanks(build.talent)) > 0;
  const hasArmory = !!(build.armory?.picks.length || build.armory?.weapons.some(Boolean));
  const href = safeHref(build.link);
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(""), 5000); return () => clearTimeout(t); }, [msg]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (/^[1-4]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) setSi(Number(e.key) - 1); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
  const copy = async () => {
    try { await navigator.clipboard.writeText(code); setMsg(tx("Code copied. Paste it into the addon or the planner's Import code.")); } catch { setMsg(tx("Could not reach the clipboard.")); }
  };
  // adds a NEW local copy (fresh id, rev 1, not shared, no link to the public build) to this browser's profile, then opens it in the planner
  const openInPlanner = async () => {

    try {
      const me = await fetch("/asbuilder/api/me", {cache:"no-store"});
      if (!me.ok && me.status !== 401) throw Error();
      const STORE = "asb.profile.v1." + (me.ok ? (await me.json()).id : "guest");
      const saved = JSON.parse(localStorage.getItem(STORE) ?? "null") ?? { builds: [], sync: {}, tomb: {} };
      const nid = newBuild(build.cls).id;
      saved.builds = [...(saved.builds ?? []), { ...structuredClone(build), id: nid, rev: 1, shared: false }];
      localStorage.setItem(STORE, JSON.stringify(saved));
      window.location.href = `/asbuilder/?b=${nid}`;
    } catch { setMsg(tx("Could not save to this browser.")); }
  };
  const stats = STAT_KEYS.filter((k) => stage.stats[k] !== undefined);

  return (
    <div className="app" style={{ ["--cls" as string]: cls.color }}>
      <aside className="side" aria-label={tx("About this build")}>
        <a className="sidelogo" href="/asbuilder"><img className="logo" src="/asbuilder/logo.webp" alt="ASBuilder" /></a>
        <div className="sidebody about">
          <div className="sidehead"><h2>{tx("About this build")}</h2></div>
          <dl className="facts">
            <div><dt>{tx("Class")}</dt><dd>{tx(cls.name)}</dd></div>
            <div><dt>{tx("By")}</dt><dd>{owner} <a href={ownerHref}>{tx("Go to profile")}</a></dd></div>
            <div><dt>{tx("Shared")}</dt><dd>{date}</dd></div>
            <div><dt>{tx("Views")}</dt><dd>{fmtViews(vw).replace(/ views?$/, "")}</dd></div>
          </dl>
          <div className="rate">
            <span className="stars" role="group" aria-label={tx("Rate this build")} onMouseLeave={() => setHover(0)}>
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" className={n <= (hover || rt.mine || 0) ? "on" : ""} disabled={!rt.signedIn || rt.own}
                  aria-label={tf(n > 1 ? "{n} stars" : "{n} star", { n })} aria-pressed={rt.mine === n} onMouseEnter={() => setHover(n)} onClick={() => vote(n)}>★</button>
              ))}
            </span>
            <small>
              {rt.count ? tf("{avg} average ({n})", { avg: fmtAvg(rt.avg), n: rt.count }) : tx("No ratings yet")}
              {(rt.own ? ` · ${tx("your build")}` : !rt.signedIn ? "" : rt.mine ? ` · ${tf("you gave {n}", { n: rt.mine })}` : "")}
              {!rt.signedIn && <> · <a href="/asbuilder">{tx("Sign in to rate")}</a></>}
            </small>
          </div>
          <span className="spacer" />
          <Community />
          <div className="sidetools">
            <button className="btn sm wide2" onClick={copy}>{tx("Copy code")}</button>
            <a className="btn sm wide2" href="/asbuilder">{tx("Open the planner")}</a>
          </div>
        </div>
        <p className="fine">{tx("Shared by a player. Not affiliated with Blizzard Entertainment; icons and UI art are theirs.")}</p>
      </aside>

      <div className="col">
        <header className="top">
          <div className="toprow">
            <label className="clsbox" style={{ ["--cc" as string]: cls.color }}>
              <Icon item={{ key: cls.key, name: cls.name, ic: cls.ic }} size={22} />
              <span className="clsname">{tx(cls.name)}</span>
            </label>
            <h1 className="pubname">{build.name}{old && <small className="oldtag">{oldLabel(build.cls)}</small>}</h1>
            <span className="spacer" />
            <button className="btn" onClick={copy}>{tx("Copy code")}</button>
            <button className="btn primary" onClick={openInPlanner}>{tx("Copy build to your profile")}</button>
            <LangSelect />
          </div>
          <div className="tabrow">
            <div className="stagectl">
              <div className="seg" role="tablist" aria-label={tx("Stages")}>
                {build.stages.map((s, i) => (
                  <button key={i} role="tab" aria-selected={i === si} className={i === si ? "on" : ""} onClick={() => setSi(i)}><kbd>{i + 1}</kbd>{tx(s.name)}</button>
                ))}
              </div>
            </div>
            <span className="hint">{tx("Loadout and stats follow the stage you pick. Talents and Armory are the same for the whole build.")}</span>
          </div>
        </header>

        {msg && <p className="toast" role="status">{tx(msg)}</p>}

        <main className="view onepage">
          <div className="opleft">
            <div className="pgroups">
              {GROUPS.map(({ group, label }) => {
                const ps = picksOf(stage.picks, group, cls.key);
                return (
                  <section key={group} className={`pgroup g-${group}`}>
                    <div className="listhead"><h2>{tx(label)}</h2><span className="count">{ps.filter((p) => !p.ban).length}</span></div>
                    <div className="rows">
                      {!ps.length && <p className="empty">{tx("Nothing planned for this stage.")}</p>}
                      {ps.map((p, n) => {
                        const it = info(cls.key, p)!;
                        const meta = p.ban ? tx("Banished") : [p.r ? `${tx(group === "spell" ? "Rank" : "Target")} ${p.r}` : "", p.r2 ? `${tx("2nd")} ${p.r2}` : "", p.alt ? tx("Alt") : ""].filter(Boolean).join(" · ");
                        return (
                          <div key={p.t + p.k} className={`row ro ${p.ban ? "ban" : ""} ${p.alt ? "alt" : ""}`} {...tp(it, p.t)}>
                            {group === "spell" && <i className="rownum" title={tx("Priority")}>{n + 1}</i>}
                            <span className="iconwrap"><Icon item={it} size={28} /><Badge item={it} /></span>
                            <div className="info"><b className={it.rarity ? "q-" + it.rarity.toLowerCase() : ""}>{tx(it.name)}</b></div>
                            {meta && <span className="rometa">{meta}</span>}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
            {(stats.length > 0 || note) && (
              <section className="pnotes">
                {stats.length > 0 && (
                  <div className="pstats">
                    <h3>{tx("Recommended stats")}</h3>
                    <ul>{stats.map((k) => <li key={k}><span>{tx(STAT_LABEL[k])}</span><b>{stage.stats[k]}{STAT_UNIT[k] ?? "%"}</b></li>)}</ul>
                  </div>
                )}
                {note && <p className="pubnote">{note}</p>}
              </section>
            )}
          </div>
          <div className="opright">
            {hasTalents && <div className="opcard"><Talents build={build} cls={cls.key} edit={() => {}} tp={tp} say={() => {}} readOnly /></div>}
            {hasArmory && <div className="opcard"><ArmoryView build={build} /></div>}
            {href && (
              <div className="opcard linkcard">
                <h3>{tx("Image link")}</h3>
                <a href={href} target="_blank" rel="noopener noreferrer nofollow ugc">{build.link}</a>
              </div>
            )}
          </div>
        </main>
      </div>
      {tipAt && <TipBox tip={tipAt} cls={cls.name} />}
      <span hidden>{id}</span>
    </div>
  );
}
