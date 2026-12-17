"use client";
// The game's own names and texts (made by scripts/i18n.py from its text tables) and the site's own words
// (scripts/ui-i18n.txt) in the 10 most spoken languages the game ships: public/i18n/<lang>.json.
import { useSyncExternalStore } from "react";

export const LANGS = [
  { code: "en", label: "English" }, { code: "zh", label: "中文" }, { code: "es", label: "Español" },
  { code: "fr", label: "Français" }, { code: "pt", label: "Português" }, { code: "ru", label: "Русский" },
  { code: "de", label: "Deutsch" }, { code: "ja", label: "日本語" }, { code: "tr", label: "Türkçe" }, { code: "ko", label: "한국어" },
];
const KEY = "asb.lang";

let lang = "en";
let dict: Record<string, string> = {};
const subs = new Set<() => void>();

// the game's text in the chosen language; anything it has no translation for stays English
export const tx = (s: string) => dict[s] ?? s;

// the same with {name} blanks filled in; the English text is the dictionary key
export const tf = (s: string, v: Record<string, string | number>) => tx(s).replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ""));

export async function setLang(code: string) {
  if (!LANGS.some((l) => l.code === code)) code = "en";
  let d: Record<string, string> = {};
  if (code !== "en") {
    try { d = await (await fetch(`/asbuilder/i18n/${code}.json`)).json(); } catch { return; }
  }
  dict = d; lang = code;
  document.documentElement.lang = code;
  try { localStorage.setItem(KEY, code); } catch {}
  subs.forEach((f) => f());
}

export function useLang() {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => lang, () => "en");
}

// call once from the page: restores the language chosen last time
export function restoreLang() {
  try { const c = localStorage.getItem(KEY); if (c && c !== "en") void setLang(c); } catch {}
}

export function LangSelect() {
  const cur = useLang();
  return (
    <select className="langsel" value={cur} onChange={(e) => void setLang(e.target.value)} aria-label={tx("Language")}>
      {LANGS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
    </select>
  );
}
