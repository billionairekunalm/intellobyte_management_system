"use client";
// One vault for the whole app: opening it in Accounts also opens it in Projects, and the other way round.
import { useEffect, useState } from "react";
import { message, supabase } from "../lib/client.ts";
import { openVault, seal, SERVICES, setLocks, unseal, webLink, type Account, type Locks } from "../lib/vault.ts";

export type Saved = Account & { id: string; rev: number };
export type Note = { text: string; bad?: boolean };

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

export type Vault = ReturnType<typeof useVault>;
export function useVault() {
  const [locks, setLocksRow] = useState<Locks | null>(); // null means no vault has been created yet
  const [key, setKey] = useState<CryptoKey>(); // only ever in memory, so a refresh or sign-out locks the vault
  const [list, setList] = useState<Saved[]>([]);
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState("");
  const [why, setWhy] = useState("");

  const start = () => loadLocks().then((row) => { setLocksRow(row); setProblem(""); }).catch((e) => setProblem(explain(e)));
  useEffect(() => { start(); }, []);

  function lock(reason = "") { setKey(undefined); setList([]); setProblem(""); setWhy(reason); }

  useEffect(() => {
    if (!key) return;
    let last = Date.now();
    const used = () => { if (Date.now() - last < IDLE) last = Date.now(); };
    const check = () => {
      // Not while a form or the recovery code is open: that would throw away something not saved yet.
      if (document.querySelector("dialog[open], .code")) last = Date.now();
      else if (Date.now() - last >= IDLE) lock("Locked, because it was not used for 15 minutes.");
    };
    const timer = setInterval(check, 10_000);
    document.addEventListener("visibilitychange", check);
    for (const e of ["pointerdown", "keydown", "scroll"]) window.addEventListener(e, used, true);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      for (const e of ["pointerdown", "keydown", "scroll"]) window.removeEventListener(e, used, true);
    };
  }, [key]);

  async function refresh(k: CryptoKey) {
    // ponytail: one page of 1000 accounts, add paging like loadExpenses if a company ever has more.
    const { data, error } = await supabase.from("accounts").select("id, data, rev").order("created_at").range(0, 999);
    if (error) throw error;
    const read = await Promise.allSettled(data.map(async (r) => ({ ...JSON.parse(await unseal(k, r.data, r.id)), id: r.id, rev: r.rev }) as Saved));
    setList(read.flatMap((r) => (r.status === "fulfilled" ? [r.value] : [])));
    const lost = read.filter((r) => r.status === "rejected").length;
    setProblem(lost ? `${lost} saved account${lost === 1 ? "" : "s"} could not be unlocked.` : "");
  }
  const reload = () => refresh(key!).catch((e) => setProblem(explain(e)));

  async function create(password: string) {
    const made = await setLocks(password);
    const { error } = await supabase.from("vault").insert(made.locks);
    if (error?.code === "23505") { await start(); throw new Error("Someone else has just created the vault. Open it with their vault password."); }
    if (error) throw error;
    setLocksRow(made.locks); setKey(made.key); setCode(made.code);
  }

  async function enter(secret: string) {
    const row = await loadLocks(); // it may have been changed on another device
    if (!row) return setLocksRow(null);
    const { key } = await openVault(row, secret);
    await refresh(key);
    setLocksRow(row); setKey(key); setWhy("");
  }

  async function change(secret: string, next: string) {
    const { raw } = await openVault((await loadLocks())!, secret);
    const made = await setLocks(next, raw);
    const { error } = await supabase.from("vault").update(made.locks).eq("id", 1).select("id").single();
    if (error) throw error;
    setLocksRow(made.locks); setCode(made.code);
  }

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
    await reload();
  }

  async function remove(a: Saved) {
    const { error } = await supabase.from("accounts").delete().eq("id", a.id);
    if (error) throw error;
    await reload();
  }

  return { locks, open: !!key, list, code, problem, why, start, lock, create, enter, change, save, remove, codeSaved: () => setCode("") };
}

/** Runs one password form. The browser needs about a second to work through the encryption. */
export function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = (work: (value: (name: string) => string) => Promise<void>) => async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try { await work((name) => String(form.get(name) ?? "")); } catch (e) { setError(explain(e)); }
    setBusy(false);
  };
  return { busy, error, submit };
}

export function UnlockForm({ vault }: { vault: Vault }) {
  const { busy, error, submit } = useSubmit();
  return (
    <>
      <form onSubmit={submit((value) => vault.enter(value("secret")))}>
        <label>Vault password<input name="secret" type="password" autoComplete="off" required /></label>
        {error ? <p className="notice bad" role="alert">{error}</p> : vault.why && <p className="notice" role="status">{vault.why}</p>}
        <button className="primary" disabled={busy}>{busy ? "Opening…" : "Open vault"}</button>
      </form>
      <p className="hint">Forgot it? Type your recovery code instead.</p>
    </>
  );
}

export async function copyText(text: string, what: string): Promise<Note> {
  try { await navigator.clipboard.writeText(text); return { text: `${what} copied.` }; }
  catch { return { text: "The browser did not allow copying. Press Details and copy it by hand.", bad: true }; }
}

export function Login({ a, hide, copy, edit, remove }: { a: Saved; hide: "email" | "service" | "project"; copy: (text: string, what: string) => void; edit: () => void; remove?: () => void }) {
  const [show, setShow] = useState(false);
  const link = webLink(a.url) ?? webLink(SERVICES[a.service] ?? "");
  const secrets = [["Email or username", a.email], ["Password", a.password], ...a.keys.map((k) => [k.name || "Key", k.value]), ["Notes", a.notes]].filter(([, value]) => value);
  return (
    <li>
      <div>
        <b>{a.service}</b>
        {hide !== "email" && a.email && <small>{a.email}</small>}
        <small>{[hide !== "project" && a.project, a.via, a.keys.length && `${a.keys.length} key${a.keys.length === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}</small>
      </div>
      <div className="actions">
        {a.password && <button onClick={() => copy(a.password, `${a.service} password`)} aria-label={`Copy ${a.service} password`}>Copy password</button>}
        {link && <a href={link} target="_blank" rel="noreferrer" aria-label={`Open ${a.service}`}>Open</a>}
        <button aria-expanded={show} onClick={() => setShow(!show)} aria-label={`Details of ${a.service}`}>{show ? "Hide" : "Details"}</button>
      </div>
      {show && (
        <div className="details">
          <dl>
            {secrets.map(([what, value], i) => <div key={i}><dt>{what}</dt><dd>{value}</dd><button onClick={() => copy(value, what)} aria-label={`Copy ${what}`}>Copy</button></div>)}
          </dl>
          <div className="actions">
            <button onClick={edit} aria-label={`Edit ${a.service}`}>Edit</button>
            {remove && <button className="danger" onClick={remove} aria-label={`Delete ${a.service}`}>Delete</button>}
          </div>
        </div>
      )}
    </li>
  );
}
