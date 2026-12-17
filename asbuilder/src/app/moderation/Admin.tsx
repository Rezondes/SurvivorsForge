"use client";
import { useCallback, useEffect, useState } from "react";

type Stats = { public_builds: number; hidden_builds: number; builds24: number; users: number; users24: number };
type BuildRow = { id: string; name: string; class: string; spec: string | null; hidden: boolean; featured: boolean; at: string; owner: string; avg: number; count: number };
type UserRow = { id: string; name: string; at: string; builds: number };
type Tab = "stats" | "builds" | "users" | "log";
type LogRow = { at: string; action: string; detail: string; ip: string };

async function api<T>(path: string, method = "GET", body?: unknown): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  try {
    const r = await fetch(path, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
    const data = await r.json().catch(() => ({}));
    return r.ok ? { ok: true, data } : { ok: false, status: r.status, error: data.error ?? "Error" };
  } catch { return { ok: false, status: 0, error: "Could not reach the server." }; }
}

const day = (s: string) => new Date(s).toISOString().slice(0, 10);

export default function Admin() {
  const [state, setState] = useState<"load" | "out" | "in">("load");
  const [tab, setTab] = useState<Tab>("stats");

  useEffect(() => {
    api<{ admin: boolean }>("/asbuilder/api/moderation/login").then((r) => setState(r.ok && r.data.admin ? "in" : "out"));
  }, []);

  if (state === "load") return <div className="boot">Loading…</div>;
  if (state === "out") return <Login onDone={() => setState("in")} />;

  return (
    <div className="adm">
      <header className="adm-top">
        <h1>ASBuilder admin</h1>
        <nav>
          {([["stats", "Overview"], ["builds", "Builds"], ["users", "Accounts"], ["log", "Log"]] as const).map(([k, l]) => (
            <button key={k} className={"btn gray" + (tab === k ? " on" : "")} onClick={() => setTab(k)}>{l}</button>
          ))}
        </nav>
        <button className="btn gray" onClick={async () => { await api("/asbuilder/api/moderation/login", "DELETE"); setState("out"); }}>Log out</button>
      </header>
      {tab === "stats" && <StatsTab onAuth={() => setState("out")} />}
      {tab === "builds" && <BuildsTab onAuth={() => setState("out")} />}
      {tab === "users" && <UsersTab onAuth={() => setState("out")} />}
      {tab === "log" && <LogTab onAuth={() => setState("out")} />}
    </div>
  );
}

function Login({ onDone }: { onDone: () => void }) {
  const [key, setKey] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="adm">
      <form className="adm-box" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr("");
        const r = await api("/asbuilder/api/moderation/login", "POST", { key });
        setBusy(false);
        if (r.ok) onDone(); else setErr(r.error);
      }}>
        <h1>ASBuilder admin</h1>
        <input className="dinput" type="password" autoComplete="current-password" placeholder="Admin key" value={key} onChange={(e) => setKey(e.target.value)} autoFocus />
        {err && <p className="err">{err}</p>}
        <button className="btn" disabled={busy || !key}>Log in</button>
      </form>
    </div>
  );
}

function StatsTab({ onAuth }: { onAuth: () => void }) {
  const [s, setS] = useState<Stats | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    const r = await api<Stats>("/asbuilder/api/moderation/stats");
    if (r.ok) { setS(r.data); setErr(""); } else if (r.status === 401) onAuth(); else setErr(r.error);
  }, [onAuth]);
  useEffect(() => { load(); }, [load]);
  if (!s) return <p className={err ? "err" : "boot"}>{err || "Loading…"}</p>;
  const cards: [string, number, string][] = [
    ["Public builds", s.public_builds, `+${s.builds24} in the last 24h`],
    ["Hidden builds", s.hidden_builds, "not shown in the gallery"],
    ["Accounts", s.users, `+${s.users24} in the last 24h`],
  ];
  return (
    <>
      <div className="adm-cards">
        {cards.map(([t, n, sub]) => (
          <div className="adm-card" key={t}><b>{n.toLocaleString("en-US")}</b><span>{t}</span><small>{sub}</small></div>
        ))}
      </div>
    </>
  );
}

function BuildsTab({ onAuth }: { onAuth: () => void }) {
  const [rows, setRows] = useState<BuildRow[]>([]);
  const [more, setMore] = useState(false);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [hiddenOnly, setHiddenOnly] = useState(false);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    const r = await api<{ items: BuildRow[]; more: boolean }>(`/asbuilder/api/moderation/builds?page=${page}&filter=${hiddenOnly ? "hidden" : "all"}&q=${encodeURIComponent(term)}`);
    if (r.ok) { setRows(r.data.items); setMore(r.data.more); setErr(""); } else if (r.status === 401) onAuth(); else setErr(r.error);
  }, [page, term, hiddenOnly, onAuth]);
  useEffect(() => { load(); }, [load]);
  const act = async (b: BuildRow, action: "hide" | "unhide" | "feature" | "unfeature" | "delete") => {
    if (action === "delete" && !confirm(`Permanently delete "${b.name}" (${b.owner})?`)) return;
    const r = await api(`/asbuilder/api/moderation/builds/${b.id}`, "POST", { action });
    if (r.ok) load(); else if (r.status === 401) onAuth(); else setErr(r.error);
  };
  return (
    <section className="adm-sec">
      <form className="adm-bar" onSubmit={(e) => { e.preventDefault(); setPage(1); setTerm(q.trim()); }}>
        <input className="dinput" placeholder="Build name, owner (name#1234) or build ID" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn">Search</button>
        <button type="button" className={"btn gray" + (hiddenOnly ? " on" : "")} onClick={() => { setPage(1); setHiddenOnly(!hiddenOnly); }}>Hidden only</button>
      </form>
      {err && <p className="err">{err}</p>}
      <table className="adm-table">
        <thead><tr><th>Build</th><th>Class</th><th>Owner</th><th>Date</th><th>Rating</th><th></th></tr></thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b.id} className={b.hidden ? "hid" : ""}>
              <td><a href={`/asbuilder/b/${b.id}`} target="_blank" rel="noopener noreferrer">{b.name}</a>{b.hidden && <em> hidden</em>}{b.featured && <em> featured</em>}</td>
              <td>{b.class}{b.spec ? ` / ${b.spec}` : ""}</td>
              <td>{b.owner}</td>
              <td>{day(b.at)}</td>
              <td>{b.count ? `${b.avg.toFixed(1)} (${b.count})` : "-"}</td>
              <td className="act">
                {!b.hidden && <button className="btn sm gray" onClick={() => act(b, b.featured ? "unfeature" : "feature")}>{b.featured ? "Unfeature" : "Feature"}</button>}
                <button className="btn sm gray" onClick={() => act(b, b.hidden ? "unhide" : "hide")}>{b.hidden ? "Show" : "Hide"}</button>
                <button className="btn sm danger" onClick={() => act(b, "delete")}>Delete</button>
              </td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={6} className="empty">No builds.</td></tr>}
        </tbody>
      </table>
      <Pager page={page} more={more} set={setPage} />
    </section>
  );
}

function UsersTab({ onAuth }: { onAuth: () => void }) {
  const [rows, setRows] = useState<UserRow[]>([]);
  const [more, setMore] = useState(false);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    const r = await api<{ items: UserRow[]; more: boolean }>(`/asbuilder/api/moderation/users?page=${page}&q=${encodeURIComponent(term)}`);
    if (r.ok) { setRows(r.data.items); setMore(r.data.more); setErr(""); } else if (r.status === 401) onAuth(); else setErr(r.error);
  }, [page, term, onAuth]);
  useEffect(() => { load(); }, [load]);
  const del = async (u: UserRow) => {
    if (!confirm(`Permanently delete account ${u.name} and its ${u.builds} shared builds?`)) return;
    const r = await api(`/asbuilder/api/moderation/users/${u.id}`, "DELETE");
    if (r.ok) load(); else if (r.status === 401) onAuth(); else setErr(r.error);
  };
  return (
    <section className="adm-sec">
      <form className="adm-bar" onSubmit={(e) => { e.preventDefault(); setPage(1); setTerm(q.trim()); }}>
        <input className="dinput" placeholder="Account name (name#1234)" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn">Search</button>
      </form>
      {err && <p className="err">{err}</p>}
      <table className="adm-table">
        <thead><tr><th>Account</th><th>Created</th><th>Shared builds</th><th></th></tr></thead>
        <tbody>
          {rows.map((u) => (
            <tr key={u.id}>
              <td>{u.name}</td><td>{day(u.at)}</td><td>{u.builds}</td>
              <td className="act"><button className="btn sm danger" onClick={() => del(u)}>Delete account</button></td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={4} className="empty">No accounts.</td></tr>}
        </tbody>
      </table>
      <Pager page={page} more={more} set={setPage} />
    </section>
  );
}

function LogTab({ onAuth }: { onAuth: () => void }) {
  const [rows, setRows] = useState<LogRow[] | null>(null);
  useEffect(() => {
    api<{ items: LogRow[] }>("/asbuilder/api/moderation/log").then((r) => { if (r.ok) setRows(r.data.items); else if (r.status === 401) onAuth(); });
  }, [onAuth]);
  if (!rows) return <p className="boot">Loading…</p>;
  return (
    <section className="adm-sec">
      <table className="adm-table">
        <thead><tr><th>Time</th><th>Event</th><th>Detail</th><th>IP (short hash)</th></tr></thead>
        <tbody>
          {rows.map((l, i) => (
            <tr key={i} className={l.action.startsWith("login_f") || l.action === "login_blocked" || l.action === "login_off" ? "hid" : ""}>
              <td>{new Date(l.at).toISOString().replace("T", " ").slice(0, 19)}</td><td>{l.action}</td><td>{l.detail}</td><td>{l.ip}</td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={4} className="empty">No entries.</td></tr>}
        </tbody>
      </table>
    </section>
  );
}

function Pager({ page, more, set }: { page: number; more: boolean; set: (n: number) => void }) {
  if (page === 1 && !more) return null;
  return (
    <div className="adm-pager">
      <button className="btn sm gray" disabled={page <= 1} onClick={() => set(page - 1)}>Previous</button>
      <span>Page {page}</span>
      <button className="btn sm gray" disabled={!more} onClick={() => set(page + 1)}>Next</button>
    </div>
  );
}
