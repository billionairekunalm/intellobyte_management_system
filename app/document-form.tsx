"use client";
import { useEffect, useRef, useState } from "react";
import { message, supabase } from "../lib/client.ts";
import { COMPANY_OWNER, fileSize, KINDS, MAX_FILE, type Doc } from "../lib/vault.ts";
import { COLOURS } from "./date-tile";
import { Pick } from "./pickers";
import type { SavedDoc } from "./vault";

export default function DocumentForm({ old, list, close, save }: { old?: SavedDoc; list: SavedDoc[]; close: () => void; save: (d: Doc, added: File[], step: (n: number) => void) => Promise<void> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [f, setF] = useState<Doc>(() => {
    if (!old) return { kind: "", name: "", owner: COMPANY_OWNER, number: "", notes: "", files: [] };
    const { id, rev, ...rest } = old;
    return rest;
  });
  const [added, setAdded] = useState<File[]>([]);
  const [people, setPeople] = useState<string[]>([]);
  const [other, setOther] = useState(false); // typing the name of someone new
  const [changed, setChanged] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  useEffect(() => {
    dialog.current?.showModal();
    supabase.from("partners").select("name").eq("is_company", false).order("name").then(({ data }) => setPeople((data ?? []).map((p) => p.name)));
  }, []);

  const set = (change: Partial<Doc>) => { setF((now) => ({ ...now, ...change })); setChanged(true); setError(""); };
  const leave = () => { if (!busy && (!changed || confirm("Close without saving this document?"))) close(); };
  const owners = [...new Set([COMPANY_OWNER, ...people, ...list.map((d) => d.owner)])];
  const owner = f.owner.trim(), name = f.name.trim();
  const twin = !old && list.find((d) => d.owner === owner && d.name.toLowerCase() === name.toLowerCase());

  function add(chosen: FileList | null) {
    const files = [...(chosen ?? [])];
    if (!files.length) return;
    const bad = files.find((x) => !x.size || x.size > MAX_FILE);
    setAdded((now) => [...now, ...files.filter((x) => x.size && x.size <= MAX_FILE)]);
    setChanged(true);
    setError(!bad ? "" : bad.size ? `${bad.name} is ${fileSize(bad.size)}. The biggest allowed is ${fileSize(MAX_FILE)}.` : `${bad.name} is empty.`);
  }

  async function submit() {
    if (!f.files.length && !added.length) return setError("Choose the file or take a photo of it");
    if (!f.kind) return setError("Choose what this document is");
    if (!name) return setError("Give the document a name");
    if (!owner) return setError("Write whose document this is");
    setBusy("Saving…");
    try {
      await save({ ...f, name, owner: owners.find((o) => o.toLowerCase() === owner.toLowerCase()) ?? owner, number: f.number.trim(), notes: f.notes.trim() }, added, (n) => setBusy(added.length > 1 ? `Saving file ${n} of ${added.length}…` : "Saving…"));
    } catch (e) { setError(message(e)); setBusy(""); }
  }

  const row = (x: { name: string; size: number }, key: string, drop: () => void) => (
    <li key={key}><span>{x.name}<small>{fileSize(x.size)}</small></span><button type="button" disabled={!!busy} onClick={drop} aria-label={`Remove ${x.name}`}>Remove</button></li>
  );
  const any = f.files.length + added.length > 0;

  return (
    <dialog ref={dialog} className="card" aria-labelledby="document-form-title" onCancel={(e) => { e.preventDefault(); leave(); }}>
      <form noValidate autoComplete="off" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <h1 id="document-form-title">{old ? "Edit document" : "Add a document"}</h1>
        <label className="drop slim" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); add(e.dataTransfer.files); }}>
          <input className="sr" type="file" multiple onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
          <span className="primary">{any ? "Add another file" : "Choose file or photo"}</span>
          <span>{any ? "Like the back side of a card" : "PDF, photo, Word or any file, up to 25 MB"}</span>
        </label>
        {any && (
          <ul className="attached" aria-label="Files">
            {f.files.map((x) => row(x, x.id, () => set({ files: f.files.filter((k) => k.id !== x.id) })))}
            {added.map((x, i) => row(x, `new${i}`, () => { setAdded(added.filter((_, n) => n !== i)); setError(""); }))}
          </ul>
        )}
        <Pick label="What is it?" value={f.kind} onChange={(kind) => set({ kind, ...(!name || name === f.kind ? { name: kind === "Other" ? "" : kind } : {}) })} none="Nothing matches. Choose Other and type its name."
          options={Object.keys(KINDS).map((k, i) => ({ value: k, label: k, colour: COLOURS[i % COLOURS.length] }))} />
        <label>Name<input value={f.name} maxLength={120} placeholder="Company PAN card" onChange={(e) => set({ name: e.target.value })} /></label>
        <fieldset>
          <legend>Whose is it?</legend>
          <div className="chips">
            {owners.map((o) => <button type="button" key={o} aria-pressed={!other && f.owner === o} onClick={() => { setOther(false); set({ owner: o }); }}>{o}</button>)}
            <button type="button" aria-pressed={other} onClick={() => { setOther(true); set({ owner: "" }); }}>Someone else</button>
          </div>
          {other && <label>Their name<input value={f.owner} maxLength={80} autoFocus onChange={(e) => set({ owner: e.target.value })} /></label>}
        </fieldset>
        <label>{KINDS[f.kind] || "Number on it"} (optional)<input className="secret" value={f.number} maxLength={100} autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} onChange={(e) => set({ number: e.target.value })} /></label>
        <label>Notes (optional)<textarea className="secret" rows={2} value={f.notes} maxLength={5000} onChange={(e) => set({ notes: e.target.value })} /></label>
        {twin && <p className="notice warn" role="status">{owner} already has “{twin.name}”. Save only if this is a different one.</p>}
        {error && <p className="notice bad" role="alert">{error}</p>}
        <div className="chips">
          <button className="primary" disabled={!!busy}>{busy || "Save document"}</button>
          <button type="button" disabled={!!busy} onClick={leave}>Cancel</button>
        </div>
      </form>
    </dialog>
  );
}
