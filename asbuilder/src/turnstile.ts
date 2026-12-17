// Cloudflare Turnstile, loaded only when a call needs it. No site key = disabled (returns "").
const KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
type TS = { render: (el: HTMLElement, o: object) => string; remove: (id: string) => void };
let loading: Promise<TS> | null = null;
const load = () =>
  (loading ??= new Promise<TS>((ok, no) => {
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.onload = () => ok((window as unknown as { turnstile: TS }).turnstile);
    s.onerror = () => { loading = null; no(new Error("turnstile")); };
    document.head.appendChild(s);
  }));

// Resolves a one-time token ("" when disabled, null when the check failed or timed out).
export async function humanToken(): Promise<string | null> {
  if (!KEY) return "";
  try {
    const ts = await load();
    const box = document.createElement("div"); // inside the open dialog (top layer) if there is one; shows only if a challenge is needed
    box.style.cssText = "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:99999";
    (document.querySelector("dialog[open]") ?? document.body).appendChild(box);
    return await new Promise<string | null>((done) => {
      const t = setTimeout(() => finish(null), 60000);
      let id = "";
      const finish = (v: string | null) => { clearTimeout(t); try { ts.remove(id); } catch {} box.remove(); done(v); };
      id = ts.render(box, {
        sitekey: KEY, appearance: "interaction-only",
        callback: (v: string) => finish(v), "error-callback": () => finish(null), "timeout-callback": () => finish(null),
      });
    });
  } catch { return null; }
}
export const HUMAN_FAIL = "Human check failed. Reload and try again.";
export const READ_ONLY_MSG = "The site is in read-only mode for a while. Your builds are safe in this browser.";
