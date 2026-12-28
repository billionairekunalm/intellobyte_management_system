"use client";
import { useEffect, useState } from "react";
import { message, supabase } from "../lib/client.ts";
import { findAccounts, openVault, seal, SERVICES, setLocks, unseal, webLink, type Account, type GroupBy, type Locks } from "../lib/vault.ts";
import AccountForm from "./account-form";
import { COLOURS } from "./date-tile";
import { Art, Icon } from "./icons";

export type Saved = Account & { id: string; rev: number };
type Note = { text: string; bad?: boolean };

const IDLE = 15 * 60_000;
const explain = (e: unknown) =>
  e && typeof e === "object" && "code" in e && e.code === "PGRST205"
    ? "The accounts vault is not switched on in Supabase yet. Run supabase/accounts.sql in the SQL Editor, then refresh this page."
    : message(e);

async function loadLocks() {
  const { data, error } = await supabase.from("vault").select("by_password, by_recovery").maybeSingle();
  if (error) throw error;
  return data as Locks | null;
}

export default function Accounts() {
  const [locks, setLocksRow] = useState<Locks | null>();
  const [key, setKey] = useState<CryptoKey>(); // only ever in memory, so a refresh or sign-out locks the vault
  const [list, setList] = useState<Saved[]>([]);
  const [code, setCode] = useState("");
  const [changing, setChanging] = useState(false);
  const [open, setOpen] = useState<{ old?: Saved }>();
  const [query, setQuery] = useState("");
  const [by, setBy] = useState<GroupBy>("email");
  const [note, setNote] = useState<Note>();
  const [busy, setBusy] = useState(false);
  const fail = (e: unknown) => setNote({ text: explain(e), bad: true });

  const start = () => loadLocks().then((row) => { setLocksRow(row); setNote(undefined); }).catch(fail);
  useEffect(() => { start(); }, []);

  function lock(why?: string) {
    setKey(undefined); setList([]); setChanging(false); setOpen(undefined); setQuery("");
    setNote(why ? { text: why } : undefined);
  }

  // Not while a form or the recovery code is open: that would throw away something not saved yet.
  const waiting = !!open || !!code;
  useEffect(() => {
    if (!key || waiting) return;
    let last = Date.now();
    const used = () => { if (Date.now() - last < IDLE) last = Date.now(); };
    const check = () => { if (Date.now() - last >= IDLE) lock("Locked, because it was not used for 15 minutes."); };
    const timer = setInterval(check, 10_000);
    document.addEventListener("visibilitychange", check);
    for (const e of ["pointerdown", "keydown", "scroll"]) window.addEventListener(e, used, true);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      for (const e of ["pointerdown", "keydown", "scroll"]) window.removeEventListener(e, used, true);
    };
  }, [key, waiting]);

  async function refresh(k: CryptoKey) {
    // ponytail: one page of 1000 accounts, add paging like loadExpenses if a company ever has more.
    const { data, error } = await supabase.from("accounts").select("id, data, rev").order("created_at").range(0, 999);
    if (error) throw error;
    const read = await Promise.allSettled(data.map(async (r) => ({ ...JSON.parse(await unseal(k, r.data, r.id)), id: r.id, rev: r.rev }) as Saved));
    setList(read.flatMap((r) => (r.status === "fulfilled" ? [r.value] : [])));
    const lost = read.filter((r) => r.status === "rejected").length;
    if (lost) setNote({ text: `${lost} saved account${lost === 1 ? "" : "s"} could not be unlocked.`, bad: true });
  }

  /** Runs one password form. The browser needs about a second to work through the encryption. */
  const submit = (work: (value: (name: string) => string) => Promise<void>) => async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setNote(undefined);
    try { await work((name) => String(form.get(name) ?? "")); } catch (error) { fail(error); }
    setBusy(false);
  };
  const fresh = (value: (name: string) => string) => {
    const next = value("next");
    if (next.length < 10) throw new Error("Use at least 10 characters. Four or five random words work well.");
    if (next !== value("again")) throw new Error("The two passwords are not the same.");
    return next;
  };

  const create = submit(async (value) => {
    const made = await setLocks(fresh(value));
    const { error } = await supabase.from("vault").insert(made.locks);
    if (error?.code === "23505") { await start(); throw new Error("Someone else has just created the vault. Open it with their vault password."); }
    if (error) throw error;
    setLocksRow(made.locks); setKey(made.key); setCode(made.code);
  });

  const enter = submit(async (value) => {
    const row = await loadLocks(); // it may have been changed on another device
    if (!row) return setLocksRow(null);
    const { key } = await openVault(row, value("secret"));
    await refresh(key);
    setLocksRow(row); setKey(key);
  });

  const change = submit(async (value) => {
    const next = fresh(value), row = await loadLocks();
    const { raw } = await openVault(row!, value("secret"));
    const made = await setLocks(next, raw);
    const { error } = await supabase.from("vault").update(made.locks).eq("id", 1).select("id").single();
    if (error) throw error;
    setLocksRow(made.locks); setChanging(false); setCode(made.code);
  });

  /** Throws when it was not saved, so the form stays open with everything typed in it. */
  async function save(a: Account, old?: Saved) {
    const id = old?.id ?? crypto.randomUUID();
    const data = await seal(key!, JSON.stringify(a), id);
    if (old) {
      const { data: hit, error } = await supabase.from("accounts").update({ data, rev: old.rev + 1 }).eq("id", id).eq("rev", old.rev).select("id");
      if (error) throw error;
      if (!hit.length) throw new Error("This account was changed or deleted on another device. Copy what you typed, press Cancel, then refresh the page.");
    } else {
      const { error } = await supabase.from("accounts").insert({ id, data });
      if (error) throw error;
    }
    setOpen(undefined);
    setNote({ text: `${a.service} is saved.` });
    await refresh(key!).catch(fail);
  }

  async function remove(a: Saved) {
    if (!confirm(`Delete ${a.service}${a.email && ` (${a.email})`} from this list? Its password and keys cannot be brought back.`)) return;
    const { error } = await supabase.from("accounts").delete().eq("id", a.id);
    if (error) return fail(error);
    setNote({ text: `${a.service} is deleted.` });
    await refresh(key!).catch(fail);
  }

  async function copy(text: string, what: string) {
    try { await navigator.clipboard.writeText(text); setNote({ text: `${what} copied.` }); }
    catch { setNote({ text: "The browser did not allow copying. Press Details and copy it by hand.", bad: true }); }
  }

  const alert = note && <p className={note.bad ? "notice bad" : "notice"} role={note.bad ? "alert" : "status"}>{note.text}</p>;
  const pass = (name: string, label: string, auto = "new-password") => <label>{label}<input name={name} type="password" autoComplete={auto} required /></label>;

  if (locks === undefined) return <section className="card"><h1>Accounts</h1>{alert ?? <p className="hint">Loading…</p>}{note && <button className="link" onClick={start}>Try again</button>}</section>;

  if (code) return (
    <section className="hello sun"><div className="vault">
      <h1>Save your recovery code</h1>
      <p>If you forget the vault password, this code is the only other way in. Nobody can reset it for you.</p>
      <p className="code">{code}</p>
      <div className="chips"><button onClick={() => copy(code, "Recovery code")}>Copy code</button></div>
      <p className="hint">Write it on paper or keep it somewhere safe outside this app. It is shown only now, and any older code has stopped working.</p>
      {alert}
      <button className="primary" onClick={() => { setCode(""); setNote({ text: "Your vault is ready." }); }}>I have saved the code</button>
    </div><Art name="keys" /></section>
  );

  if (!locks) return (
    <section className="hello sun"><div className="vault">
      <h1>Create your accounts vault</h1>
      <p>Keep every login and key in one place. Choose a vault password that is different from your sign-in password.</p>
      <form onSubmit={create}>
        {pass("next", "Vault password (10 characters or more)")}{pass("again", "Type it again")}
        {alert}
        <button className="primary" disabled={busy}>{busy ? "Creating…" : "Create vault"}</button>
      </form>
    </div><Art name="keys" /></section>
  );

  if (!key) return (
    <section className="hello sun"><div className="vault">
      <h1>Accounts are locked</h1>
      <form onSubmit={enter}>
        {pass("secret", "Vault password", "off")}
        {alert}
        <button className="primary" disabled={busy}>{busy ? "Opening…" : "Open vault"}</button>
      </form>
      <p className="hint">Forgot it? Type your recovery code instead.</p>
    </div><Art name="keys" /></section>
  );

  if (changing) return (
    <section className="hello sun"><div className="vault">
      <h1>Change vault password</h1>
      <form onSubmit={change}>
        {pass("secret", "Current vault password or recovery code", "off")}{pass("next", "New vault password (10 characters or more)")}{pass("again", "Type the new one again")}
        {alert}
        <div className="chips"><button className="primary" disabled={busy}>{busy ? "Changing…" : "Change password"}</button><button type="button" disabled={busy} onClick={() => { setChanging(false); setNote(undefined); }}>Cancel</button></div>
      </form>
      <p className="hint">You will also get a new recovery code.</p>
    </div><Art name="keys" /></section>
  );

  const groups = findAccounts(list, query, by);
  return (
    <div className="stack">
      <div className="head">
        <h1>Accounts <span className="count">{list.length}</span></h1>
        <button className="primary" onClick={() => { setNote(undefined); setOpen({}); }}><Icon name="plus" />Add account</button>
      </div>
      {alert}
      {list.length > 0 && (
        <div className="filters">
          <label>Search<input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Service, email or project" /></label>
          <label>Group by
            <select value={by} onChange={(e) => setBy(e.target.value as GroupBy)}><option value="email">Email</option><option value="service">Service</option><option value="project">Project</option></select>
          </label>
        </div>
      )}
      <div className="folders">
        {groups.map(([title, items], i) => (
          <section key={title} className={`folder ${COLOURS[i % COLOURS.length]}`}>
            <div className="papers" aria-hidden="true">{items.slice(0, 3).map((a) => <i key={a.id}>{a.service.slice(0, 2)}</i>)}</div>
            <h2>{title}</h2>
            <div className="inside">
              <p>{items.length} account{items.length === 1 ? "" : "s"}</p>
              <ul className="entries">
                {items.map((a) => <Entry key={a.id} a={a} by={by} copy={copy} edit={() => { setNote(undefined); setOpen({ old: a }); }} remove={() => remove(a)} />)}
              </ul>
            </div>
          </section>
        ))}
      </div>
      {!groups.length && <div className="empty"><Art name="empty" /><p>{list.length ? "No accounts match this search." : "No accounts yet. Press Add account to save the first one."}</p></div>}
      <div className="chips"><button onClick={() => lock()}>Lock now</button><button onClick={() => { setNote(undefined); setChanging(true); }}>Change vault password</button></div>
      {open && <AccountForm key={open.old?.id ?? "new"} old={open.old} list={list} close={() => setOpen(undefined)} save={(a) => save(a, open.old)} />}
    </div>
  );
}

function Entry({ a, by, copy, edit, remove }: { a: Saved; by: GroupBy; copy: (text: string, what: string) => void; edit: () => void; remove: () => void }) {
  const [show, setShow] = useState(false);
  const link = webLink(a.url) ?? webLink(SERVICES[a.service] ?? "");
  const secret = (what: string, value: string) => (
    <div key={what}><dt>{what}</dt><dd>{value}</dd><button onClick={() => copy(value, what)} aria-label={`Copy ${what}`}>Copy</button></div>
  );
  return (
    <li>
      <div>
        <b>{a.service}</b>
        {by !== "email" && a.email && <small>{a.email}</small>}
        <small>{[by !== "project" && a.project, a.via, a.keys.length && `${a.keys.length} key${a.keys.length === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}</small>
      </div>
      <div className="actions">
        {a.password && <button onClick={() => copy(a.password, `${a.service} password`)} aria-label={`Copy ${a.service} password`}>Copy password</button>}
        {link && <a href={link} target="_blank" rel="noreferrer" aria-label={`Open ${a.service}`}>Open</a>}
        <button aria-expanded={show} onClick={() => setShow(!show)} aria-label={`Details of ${a.service}`}>{show ? "Hide" : "Details"}</button>
      </div>
      {show && (
        <div className="details">
          <dl>
            {a.email && secret("Email or username", a.email)}
            {a.password && secret("Password", a.password)}
            {a.keys.map((k, i) => <div key={i}><dt>{k.name || "Key"}</dt><dd>{k.value}</dd><button onClick={() => copy(k.value, k.name || "Key")} aria-label={`Copy ${k.name || "key"}`}>Copy</button></div>)}
            {a.notes && secret("Notes", a.notes)}
          </dl>
          <div className="actions"><button onClick={edit} aria-label={`Edit ${a.service}`}>Edit</button><button className="danger" onClick={remove} aria-label={`Delete ${a.service}`}>Delete</button></div>
        </div>
      )}
    </li>
  );
}
