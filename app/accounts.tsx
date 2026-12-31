"use client";
import { useState } from "react";
import { message } from "../lib/client.ts";
import { findAccounts, type GroupBy } from "../lib/vault.ts";
import AccountForm from "./account-form";
import Documents from "./documents";
import { COLOURS } from "./date-tile";
import { Art, Icon } from "./icons";
import { copyText, Login, UnlockForm, useSubmit, type Note, type Saved, type Vault } from "./vault";
import { Pick } from "./pickers";

const newPassword = (value: (name: string) => string) => {
  const next = value("next");
  if (next.length < 10) throw new Error("Use at least 10 characters. Four or five random words work well.");
  if (next !== value("again")) throw new Error("The two passwords are not the same.");
  return next;
};
const pass = (name: string, label: string, auto = "new-password") => <label>{label}<input name={name} type="password" autoComplete={auto} required /></label>;

export default function Accounts({ vault }: { vault: Vault }) {
  const { locks, list, code, problem } = vault;
  const { busy, error, submit } = useSubmit();
  const [part, setPart] = useState<"logins" | "documents">("logins");
  const [changing, setChanging] = useState(false);
  const [open, setOpen] = useState<{ old?: Saved }>();
  const [query, setQuery] = useState("");
  const [by, setBy] = useState<GroupBy>("email");
  const [note, setNote] = useState<Note>();
  const wrong = error && <p className="notice bad" role="alert">{error}</p>;

  async function remove(a: Saved) {
    if (!confirm(`Delete ${a.service}${a.email && ` (${a.email})`} from this list? Its password and keys cannot be brought back.`)) return;
    try { await vault.remove(a); setNote({ text: `${a.service} is deleted.` }); } catch (e) { setNote({ text: message(e), bad: true }); }
  }
  const copy = async (text: string, what: string) => setNote(await copyText(text, what));
  const alert = problem ? <p className="notice bad" role="alert">{problem}</p> : note && <p className={note.bad ? "notice bad" : "notice"} role={note.bad ? "alert" : "status"}>{note.text}</p>;

  if (locks === undefined) return <section className="card"><h1>Vault</h1>{alert || <p className="hint">Loading…</p>}{problem && <button className="link" onClick={vault.start}>Try again</button>}</section>;

  const screen = code ? (
    <>
      <h1>Save your recovery code</h1>
      <p>If you forget the vault password, this code is the only other way in. Nobody can reset it for you.</p>
      <p className="code">{code}</p>
      <div className="chips"><button onClick={() => copy(code, "Recovery code")}>Copy code</button></div>
      <p className="hint">Write it on paper or keep it somewhere safe outside this app. It is shown only now, and any older code has stopped working.</p>
      {alert}
      <button className="primary" onClick={() => { vault.codeSaved(); setNote({ text: "Your vault is ready." }); }}>I have saved the code</button>
    </>
  ) : !locks ? (
    <>
      <h1>Create your vault</h1>
      <p>Keep every login, key and important document in one place. Choose a vault password that is different from your sign-in password.</p>
      <form key="create" onSubmit={submit((value) => vault.create(newPassword(value)))}>
        {pass("next", "Vault password (10 characters or more)")}{pass("again", "Type it again")}
        {wrong}
        <button className="primary" disabled={busy}>{busy ? "Creating…" : "Create vault"}</button>
      </form>
    </>
  ) : !vault.open ? (
    <><h1>Your vault is locked</h1><UnlockForm vault={vault} /></>
  ) : changing && (
    <>
      <h1>Change vault password</h1>
      <form key="change" onSubmit={submit(async (value) => { await vault.change(value("secret"), newPassword(value)); setChanging(false); })}>
        {pass("secret", "Current vault password or recovery code", "off")}{pass("next", "New vault password (10 characters or more)")}{pass("again", "Type the new one again")}
        {wrong}
        <div className="chips"><button className="primary" disabled={busy}>{busy ? "Changing…" : "Change password"}</button><button type="button" disabled={busy} onClick={() => { setChanging(false); setNote(undefined); }}>Cancel</button></div>
      </form>
      <p className="hint">You will also get a new recovery code.</p>
    </>
  );
  if (screen) return <section className="hello sun"><div className="vault">{screen}</div><Art name="keys" /></section>;

  const groups = findAccounts(list, query, by);
  return (
    <div className="stack">
      <div className="switch" role="group" aria-label="Vault">
        <button aria-pressed={part === "logins"} onClick={() => { setNote(undefined); setPart("logins"); }}>Logins</button>
        <button aria-pressed={part === "documents"} onClick={() => { setNote(undefined); setPart("documents"); }}>Documents</button>
      </div>
      {part === "documents" ? <Documents vault={vault} /> : (<>
      <div className="head">
        <h1>Logins <span className="count">{list.length}</span></h1>
        <button className="primary" onClick={() => { setNote(undefined); setOpen({}); }}><Icon name="plus" />Add account</button>
      </div>
      {alert}
      {list.length > 0 && (
        <div className="filters">
          <label>Search<input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Service, email or project" /></label>
          <Pick label="Group by" value={by} onChange={(v) => setBy(v as GroupBy)} options={[{ value: "email", label: "Email" }, { value: "service", label: "Service" }, { value: "project", label: "Project" }]} />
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
                {items.map((a) => <Login key={a.id} a={a} hide={by} copy={copy} edit={() => { setNote(undefined); setOpen({ old: a }); }} remove={() => remove(a)} />)}
              </ul>
            </div>
          </section>
        ))}
      </div>
      {!groups.length && <div className="empty"><Art name="empty" /><p>{list.length ? "No accounts match this search." : "No accounts yet. Press Add account to save the first one."}</p></div>}
      </>)}
      <div className="chips"><button onClick={() => { setNote(undefined); setQuery(""); vault.lock(); }}>Lock now</button><button onClick={() => { setNote(undefined); setChanging(true); }}>Change vault password</button></div>
      {open && <AccountForm key={open.old?.id ?? "new"} old={open.old} list={list} close={() => setOpen(undefined)}
        save={async (a) => { await vault.save(a, open.old); setOpen(undefined); setNote({ text: `${a.service} is saved.` }); }} />}
    </div>
  );
}
