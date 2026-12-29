"use client";
import { useEffect, useRef, useState } from "react";
import { message, supabase } from "../lib/client.ts";
import { SERVICES, strongPassword, webLink, type Account } from "../lib/vault.ts";
import type { Saved } from "./vault";
import { Pick } from "./pickers";

const VIA = ["Email and password", "Google", "GitHub", "Phone number", "Other"];
const unique = (l: string[]) => [...new Set(l.filter(Boolean))].sort();

export default function AccountForm({ old, project = "", list, close, save }: { old?: Saved; project?: string; list: Saved[]; close: () => void; save: (a: Account) => Promise<void> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [f, setF] = useState<Account>(() => {
    if (!old) return { service: "", email: "", via: VIA[0], password: "", project, url: "", notes: "", keys: [] };
    const { id, rev, ...rest } = old;
    return rest;
  });
  const [projects, setProjects] = useState<string[]>([]); // suggestions, so the name matches the one in Projects
  const [shown, setShown] = useState(false);
  const [changed, setChanged] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
    dialog.current?.querySelector("input")?.focus();
    supabase.from("projects").select("name").then(({ data }) => setProjects((data ?? []).map((p) => p.name)));
  }, []);

  const set = (change: Partial<Account>) => { setF((now) => ({ ...now, ...change })); setChanged(true); setError(""); };
  const setKey = (i: number, change: Partial<Account["keys"][number]>) => set({ keys: f.keys.map((k, n) => (n === i ? { ...k, ...change } : k)) });
  const leave = () => { if (!busy && (!changed || confirm("Close without saving what you typed?"))) close(); };
  const mask = shown ? "secret" : "secret masked"; // plain text boxes, so the browser does not offer to save them elsewhere

  const typed = f.service.trim(), email = f.email.trim();
  const service = Object.keys(SERVICES).find((s) => s.toLowerCase() === typed.toLowerCase()) ?? typed; // "supabase" still gets its link
  const twin = !old && service && list.find((a) => a.service.toLowerCase() === service.toLowerCase() && a.email.toLowerCase() === email.toLowerCase());

  async function submit() {
    if (!service) return setError("Choose or type the service, like Supabase");
    if (f.url.trim() && !webLink(f.url)) return setError("The link should look like https://example.com");
    const keys = f.keys.map((k) => ({ name: k.name.trim(), value: k.value.trim() })).filter((k) => k.name || k.value);
    if (keys.some((k) => !k.value)) return setError("One key has a name but no value");
    setBusy(true);
    try { await save({ ...f, service, email, project: f.project.trim(), url: f.url.trim(), notes: f.notes.trim(), keys }); }
    catch (e) { setError(message(e)); setBusy(false); }
  }

  return (
    <dialog ref={dialog} className="card" aria-labelledby="account-title" onCancel={(e) => { e.preventDefault(); leave(); }}>
      <form noValidate autoComplete="off" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <h1 id="account-title">{old ? "Edit account" : "Add an account"}</h1>
        <div className="two">
          <label>Service<input list="services" value={f.service} maxLength={80} placeholder="Supabase" onChange={(e) => set({ service: e.target.value })} /></label>
          <label>Project or client (optional)<input list="projects" value={f.project} maxLength={80} onChange={(e) => set({ project: e.target.value })} /></label>
        </div>
        <label>Email or username<input list="emails" value={f.email} maxLength={200} autoCapitalize="none" spellCheck={false} onChange={(e) => set({ email: e.target.value })} /></label>
        <Pick label="How do you sign in?" value={f.via} onChange={(via) => set({ via })} options={VIA.map((v) => ({ value: v, label: v }))} />
        <label>Password<input className={mask} value={f.password} maxLength={500} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => set({ password: e.target.value })} /></label>
        <div className="chips">
          <button type="button" aria-pressed={shown} onClick={() => setShown(!shown)}>{shown ? "Hide password and keys" : "Show password and keys"}</button>
          {!f.password && <button type="button" onClick={() => { set({ password: strongPassword() }); setShown(true); }}>Make a strong password</button>}
        </div>
        <fieldset>
          <legend>API keys and tokens</legend>
          {f.keys.map((k, i) => (
            <div className="keyrow" key={i}>
              <label>Name<input value={k.name} maxLength={80} placeholder="API key" onChange={(e) => setKey(i, { name: e.target.value })} /></label>
              <label>Key<textarea className={mask} rows={1} value={k.value} maxLength={20000} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(e) => setKey(i, { value: e.target.value })} /></label>
              <button type="button" aria-label={`Remove key ${i + 1}`} onClick={() => set({ keys: f.keys.filter((_, n) => n !== i) })}>Remove</button>
            </div>
          ))}
          <div className="chips"><button type="button" onClick={() => set({ keys: [...f.keys, { name: "", value: "" }] })}>Add a key</button></div>
        </fieldset>
        <label>Link (optional)<input value={f.url} maxLength={500} inputMode="url" autoCapitalize="none" placeholder={SERVICES[service] ?? "https://"} onChange={(e) => set({ url: e.target.value })} /></label>
        <label>Notes (optional)<textarea className="secret" rows={2} value={f.notes} maxLength={5000} onChange={(e) => set({ notes: e.target.value })} /></label>
        <datalist id="services">{unique([...Object.keys(SERVICES), ...list.map((a) => a.service)]).map((v) => <option key={v} value={v} />)}</datalist>
        <datalist id="projects">{unique([...projects, ...list.map((a) => a.project)]).map((v) => <option key={v} value={v} />)}</datalist>
        <datalist id="emails">{unique(list.map((a) => a.email)).map((v) => <option key={v} value={v} />)}</datalist>
        {twin && <p className="notice warn" role="status">You already have {twin.service} with this email. Save only if this is a different one.</p>}
        {error && <p className="notice bad" role="alert">{error}</p>}
        <div className="chips">
          <button className="primary" disabled={busy}>{busy ? "Saving…" : "Save account"}</button>
          <button type="button" disabled={busy} onClick={leave}>Cancel</button>
        </div>
      </form>
    </dialog>
  );
}
