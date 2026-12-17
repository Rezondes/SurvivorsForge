import type { Store } from "./merge";
import type { Build } from "./lib";

const source = process.env.NEXT_PUBLIC_TRANSFER_ORIGIN;
const api = "/asbuilder/api/handoff";
export const boot = async () => false;
export const transferEnabled = !!source;

function validate(store: Store) {
  if (!Array.isArray(store?.builds)) throw Error("Unreadable profile.");
  for (const b of store.builds) {
    if (!b || typeof b.id !== "string" || !/^[\w-]{1,40}$/.test(b.id) || b.id in Object.prototype ||
        typeof b.name !== "string" || typeof b.cls !== "string" ||
        !Array.isArray(b.stages) || b.stages.length !== 4 || b.stages.some(s => !Array.isArray(s?.picks)))
      throw Error("Invalid build. The transfer was stopped.");
  }
}

// Preserve both versions on conflict, even at equal revision. Never replay deletion markers over live builds.
export function combineProfiles(current: Store, incoming: Store): Store {
  validate(current);
  validate(incoming);
  const out: Store = { ...current, builds: [...current.builds], sync: {...incoming.sync, ...current.sync}, tomb: {...current.tomb} };
  const used = new Map(out.builds.map(b => [b.id, b]));
  const content = ({id, shared, ...rest}: Build) => JSON.stringify(rest);
  for (const b of incoming.builds) {
    let id = b.id;
    let suffix = 0;
    while (used.has(id) || id in out.tomb) {
      if (used.has(id) && content(used.get(id)!) === content(b)) break;
      id = b.id.slice(0, 24) + "_legacy" + (++suffix);
    }
    if (used.has(id)) continue;
    const restored = {...b, id, shared: false};
    used.set(id, restored);
    out.builds.push(restored);
  }
  for (const [id, rev] of Object.entries(incoming.tomb ?? {})) {
    if (!used.has(id) && !(id in Object.prototype) && Number.isSafeInteger(rev)) out.tomb[id] = Math.max(out.tomb[id] ?? 0, rev);
  }
  return out;
}

async function post(url: string, body: object) {
  const r = await fetch(url, { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body) });
  const data = await r.json();
  if (!r.ok) throw Error(data.error || "Unable to transfer.");
  return data;
}

let active: Window | null = null;
export function startTransfer() {
  if (!source) return alert("Transfers are disabled.");
  if (active && !active.closed) return active.focus();
  const popup = window.open("about:blank", "_blank", "popup,width=560,height=620");
  if (!popup) return alert("Please allow popups for the transfer.");
  active = popup;
  let challenge = "";
  const timer = setInterval(() => { if (popup.closed) close(); }, 1000);
  const timeout = setTimeout(() => { close(); alert("Transfer timed out. Please try again."); }, 300000);
  function close() {
    window.removeEventListener("message", receive);
    clearInterval(timer);
    clearTimeout(timeout);
    popup?.close();
    active = null;
  }
  function failed(e: unknown) {
    close();
    alert((e instanceof Error ? e.message : "Unable to restore.") + " Your originals are unchanged. Please retry.");
  }
  async function receive(event: MessageEvent) {
    if (!challenge || event.origin !== source || event.source !== popup ||
        event.data?.type !== "asb-transfer" || event.data.challenge !== challenge) return;
    close();
    try {
      const {proof, profile} = event.data;
      if (!profile && !proof) return;
      if (profile) validate(profile);
      const r = await fetch("/asbuilder/api/me", {cache:"no-store"});
      if (r.status !== 401 && !r.ok) throw Error("Could not check the active profile.");
      const current = r.ok ? await r.json() : null;
      const destination = proof ? JSON.parse(proof.data) : current;
      if (current && proof && String(destination.id) !== String(current.id)) throw Error("Sign out of your other ASBuilder account first.");
      const label = destination ? destination.name + "#" + destination.tag : "Guest (local only)";
      if (!window.confirm("Restore to " + label + "?\n" + (profile?.builds.length ?? 0) + " local builds selected. Conflicting copies will be kept.")) return;
      const user = proof ? await post(api + "/claim", proof) : current;
      if (user) localStorage.setItem("asb.me", "1");
      if (profile) {
        const key = "asb.profile.v1." + (user?.id ?? "guest");
        const raw = localStorage.getItem(key);
        const existing = raw === null ? {builds:[], sync:{}, tomb:{}} : JSON.parse(raw);
        const merged = JSON.stringify(combineProfiles(existing, profile));
        localStorage.setItem(key, merged);
        if (localStorage.getItem(key) !== merged) throw Error("Could not verify profile.");
      }
      location.reload();
    } catch (e) { failed(e); }
  }
  window.addEventListener("message", receive);
  post(api, {}).then(data => {
    challenge = data.challenge;
    popup.location.replace(source + "/transfer#" + challenge);
  }).catch(failed);
}
