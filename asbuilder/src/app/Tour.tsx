"use client";

import { useEffect, useRef, useState } from "react";
import { tx, useLang } from "@/i18n";
import { CLASSES, info, kindList } from "@/lib";
import { Badge, Icon } from "./Planner";

// First-visit walkthrough, also opened by the "?" button. Four steps, each with a small looping CSS animation.
const KEY = "asb.tour.v1";
export const tourSeen = () => { try { return !!localStorage.getItem(KEY); } catch { return true; } };
const markSeen = () => { try { localStorage.setItem(KEY, "1"); } catch {} };

const STEPS = [
  { title: "Start a build", text: "Pick your class at the top, give the build a name and press New build. Your builds are listed on the left and saved in this browser, so you can keep as many as you like." },
  { title: "Fill each stage", text: "A run has four stages: early, mid, end and endless (keys 1-4). Click icons on the right, or drag them into the slots. Spells are numbered by priority and the addon picks from left to right, so drag them into the order you want. Banish marks a spell you never want to see." },
  { title: "Talents, Armory and notes", text: "Left-click a talent to add a rank, right-click to remove one. Turn on Leveling path to record the order you take them in. Armory is for set bonuses and weapons. Notes, image link and recommended stats sit at the bottom of Loadout." },
  { title: "Use it in game, share it", text: "Copy code gives you a text to paste into the addon's import box. Share publicly puts the build in Public builds, where others can rate it or copy it. You only pick a name, no email or password. The ? button brings this guide back." },
];

function Scene({ step }: { step: number }) {
  // warrior spells: Whirlwind and Execute first, the third one ends up banished in the animation
  const warrior = kindList("spell", "warrior");
  const mage = ["whirlwind", "execute", "bloodthirst", "battle_shout", "cleave", "mortal_strike"].map((k) => warrior.find((x) => x.key === k)!).filter(Boolean);
  const picks = CLASSES.slice(0, 5);
  // one amulet per stage: luck and gold early, Fire Lord mid, the legendary Whirlwind amulet at the end
  const amulets = [
    kindList("amulet", "warrior").find((a) => a.key === "south_seas_kelp"),
    kindList("amulet", "warrior").find((a) => a.key === "fire_lord"),
    info("warrior", { t: "legend", k: "whirlwind", r: 0 }),
  ];
  if (step === 0) return (
    <div className="tscene s0" aria-hidden>
      <div className="trow">
        {picks.map((c, i) => <span key={c.key} className="tchip" style={{ ["--i" as string]: i, ["--c" as string]: c.color }}><Icon item={{ key: c.key, name: c.name, ic: c.ic }} size={30} /></span>)}
      </div>
      <div className="trow">
        <span className="tfield"><span className="ttype">My Build</span></span>
        <span className="tbtn primary tpulse">+ New build</span>
      </div>
      <div className="tlist"><span className="tli"><Icon item={{ key: "warrior", name: "Warrior", ic: CLASSES[0].ic }} size={22} />My Build</span></div>
    </div>
  );
  if (step === 1) return (
    <div className="tscene s1" aria-hidden>
      <div className="tseg">{["1 Early", "2 Mid", "3 End"].map((s, i) => <span key={s} style={{ ["--i" as string]: i }}>{s}</span>)}</div>
      <div className="tboth">
        <div className="tslots">
          {[0, 1, 2].map((i) => (
            <span key={i} className="tslot" style={{ ["--i" as string]: i }}>
              <i>{i + 1}</i>{mage[i] && <Icon item={mage[i]} size={34} />}
              {i === 2 && <b className="tx" />}
            </span>
          ))}
        </div>
        <div className="tamu">
          {amulets.map((a, i) => a && (
            <span key={a.key} className="tamu1" style={{ ["--i" as string]: i }}>
              <span className="tslot filled"><span><Icon item={a} size={34} /><Badge item={a} /></span></span>
              <small className={a.rarity === "Legendary" ? "q-legendary" : ""}>{tx(a.name)}</small>
            </span>
          ))}
          <span className="tslot empty" />
        </div>
        <div className="tpal">{mage.map((it, i) => <span key={it.key} className={`tpi ${i < 3 ? "tp" + i : ""}`}><Icon item={it} size={30} /></span>)}</div>
      </div>
    </div>
  );
  if (step === 2) return (
    <div className="tscene s2" aria-hidden>
      <svg viewBox="0 0 200 150" className="ttree">
        <line x1="40" y1="25" x2="40" y2="75" /><line x1="40" y1="75" x2="100" y2="75" /><line x1="100" y1="75" x2="100" y2="125" /><line x1="100" y1="75" x2="160" y2="75" />
        {[[40, 25], [40, 75], [100, 75], [160, 75], [100, 125]].map(([x, y], i) => <g key={i} className="tn" style={{ ["--i" as string]: i }}><rect x={x - 17} y={y - 17} width="34" height="34" rx="7" /><text x={x} y={y + 5} textAnchor="middle">{["1", "2", "3", "3", "5"][i]}</text></g>)}
      </svg>
      <div className="tcol">
        <span className="tbtn on tmini">{tx("Leveling path")}</span>
        <span className="tbtn tmini">{tx("Armory")}</span>
      </div>
    </div>
  );
  return (
    <div className="tscene s3" aria-hidden>
      <div className="tflow">
        <span className="tbtn tcopy">{tx("Copy code")}</span>
        <i className="tarrow" />
        <span className="taddon"><small>{tx("Addon import")}</small>ASB2:XWBAd3YX…</span>
      </div>
      <div className="tflow second">
        <span className="tbtn primary tshare">{tx("Share publicly")}</span>
        <i className="tarrow" />
        <span className="tlink">forge.rezondes.net/asbuilder/b/k3x9</span>
        <span className="tstars">★★★★★</span>
      </div>
    </div>
  );
}

export default function Tour({ open, onClose }: { open: boolean; onClose: () => void }) {
  useLang();
  const ref = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState(0);
  useEffect(() => {
    const d = ref.current; if (!d) return;
    if (open && !d.open) { setStep(0); d.showModal(); }
    if (!open && d.open) d.close();
  }, [open]);
  const close = () => { markSeen(); onClose(); };
  const last = step === STEPS.length - 1;
  const s = STEPS[step];
  return (
    <dialog ref={ref} className="dlg tour" aria-label={tx("How it works")} onCancel={close} onClose={() => { if (open) close(); }}
      onKeyDown={(e) => { if (e.key === "ArrowRight" && !last) setStep(step + 1); if (e.key === "ArrowLeft" && step) setStep(step - 1); }}>
      <div className="tdots" role="tablist">{STEPS.map((x, i) => <button key={i} role="tab" aria-selected={i === step} aria-label={tx(x.title)} className={i === step ? "on" : i < step ? "done" : ""} onClick={() => setStep(i)} />)}</div>
      <div key={step} className="tbody">
        <Scene step={step} />
        <h2>{step + 1}. {tx(s.title)}</h2>
        <p>{tx(s.text)}</p>
      </div>
      <div className="dlgbtn tfoot">
        <button className="btn ghost" onClick={close}>{tx("Skip")}</button>
        <span className="spacer" />
        {step > 0 && <button className="btn" onClick={() => setStep(step - 1)}>{tx("Back")}</button>}
        <button className="btn primary" autoFocus onClick={() => (last ? close() : setStep(step + 1))}>{tx(last ? "Let's go" : "Next")}</button>
      </div>
    </dialog>
  );
}
