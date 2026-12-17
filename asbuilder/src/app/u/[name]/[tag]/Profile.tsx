"use client";

import { useEffect, useState } from "react";
import { LangSelect, restoreLang, tf, tx, useLang } from "@/i18n";
import { CLASSES, oldLabel, TALENTS, treeSlug } from "@/lib";
import { Icon, fmtAvg, fmtViews } from "../../../Planner";

// A player's public builds, same shell as the planner: logo + player card on the left, build cards on the right.
type Item = { id: string; name: string; class: string; spec: string | null; at: string; avg: number; count: number; views: number; old?: boolean };
export default function Profile({ owner, items: all }: { owner: string; items: Item[] }) {
  useLang();
  useEffect(restoreLang, []);
  const [cls, setCls] = useState("");
  const [sort, setSort] = useState<"new" | "top" | "views">("new");
  const classes = CLASSES.filter((c) => all.some((b) => b.class === c.key));
  const items = [...all].filter((b) => !cls || b.class === cls).sort((a, b) => (sort === "top" ? (b.count ? b.avg : 0) - (a.count ? a.avg : 0) : sort === "views" ? b.views - a.views : b.at.localeCompare(a.at)));
  const rated = all.filter((b) => b.count);
  const avg = rated.length ? rated.reduce((n, b) => n + b.avg, 0) / rated.length : 0;
  const views = all.reduce((n, b) => n + b.views, 0);
  const [name, tag] = owner.split("#");
  return (
    <div className="app">
      <aside className="side" aria-label={tx("Player")}>
        <a className="sidelogo" href="/asbuilder"><img className="logo" src="/asbuilder/logo.webp" alt="ASBuilder" /></a>
        <div className="sidebody about">
          <div className="sidehead"><h2>{tx("Player")}</h2></div>
          <div className="whoami"><b>{name}</b><small>#{tag}</small></div>
          <dl className="facts">
            <div><dt>{tx("Public builds")}</dt><dd>{all.length}</dd></div>
            <div><dt>{tx("Views")}</dt><dd>{views}</dd></div>
            <div><dt>{tx("Average rating")}</dt><dd>{avg ? `★ ${fmtAvg(avg)}` : tx("No ratings")}</dd></div>
          </dl>
          <span className="spacer" />
          <div className="sidetools"><a className="btn sm wide2" href="/asbuilder">{tx("Open the planner")}</a></div>
        </div>
        <p className="fine">{tx("Shared by a player. Not affiliated with Blizzard Entertainment; icons and UI art are theirs.")}</p>
      </aside>

      <div className="col">
        <header className="top">
          <div className="toprow">
            <h1 className="pubname">{name}<small className="dim">#{tag}</small></h1>
            <span className="dim">{tf(all.length === 1 ? "{n} public build" : "{n} public builds", { n: all.length })}</span>
            <span className="spacer" />
            <LangSelect />
          </div>
          <div className="tabrow">
            <div className="galbar">
              <select value={cls} onChange={(e) => setCls(e.target.value)} aria-label={tx("Class filter")}>
                <option value="">{tx("All classes")}</option>
                {classes.map((c) => <option key={c.key} value={c.key}>{tx(c.name)}</option>)}
              </select>
              <select value={sort} onChange={(e) => setSort(e.target.value as "new" | "top" | "views")} aria-label={tx("Sort")}>
                <option value="new">{tx("Newest")}</option>
                <option value="top">{tx("Top rated")}</option>
                <option value="views">{tx("Most viewed")}</option>
              </select>
            </div>
          </div>
        </header>
        <main className="view">
          {!items.length ? <p className="soon">{tx("No public builds here yet. Builds shared by players will show up here.")}</p> : (
            <div className="galgrid" style={{ ["--rows" as string]: Math.ceil(items.length / 4) }}>
              {items.map((b) => {
                const c = CLASSES.find((x) => x.key === b.class) ?? CLASSES[0];
                const sn = b.spec ? (TALENTS[c.key] ?? []).find((t) => treeSlug(t.name) === b.spec)?.name : "";
                return (
                  <a key={b.id} className="galcard" href={`/asbuilder/b/${b.id}`} style={{ ["--c" as string]: c.color }}>
                    <Icon item={{ key: c.key, name: c.name, ic: c.ic }} size={36} />
                    <span className="galtext">
                      <b>{b.name}</b>
                      <small>{tx(c.name)}{sn ? ` · ${tx(sn)}` : ""}</small>
                      {b.old ? <small className="oldtag">{oldLabel(c.key)}</small> : <small>{String(b.at).slice(0, 10)}</small>}
                    </span>
                    <span className="galmeta">
                      {b.count ? <b>★ {fmtAvg(b.avg)} ({b.count})</b> : <span>{tx("No ratings")}</span>}
                      <span>{fmtViews(b.views)}</span>
                    </span>
                  </a>
                );
              })}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
