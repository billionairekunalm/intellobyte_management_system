"use client";
import { useEffect, useRef, useState } from "react";
import { download, message } from "../lib/client.ts";
import { fileSize, findDocuments, KINDS, viewAs } from "../lib/vault.ts";
import { COLOURS } from "./date-tile";
import DocumentForm from "./document-form";
import { Art, Icon } from "./icons";
import { copyText, type Note, type SavedDoc, type Vault } from "./vault";

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

/** Only shown while the vault is open, so locking it also closes any document. */
export default function Documents({ vault }: { vault: Vault }) {
  const { documents: list, problem } = vault;
  const [query, setQuery] = useState("");
  const [note, setNote] = useState<Note>();
  const [form, setForm] = useState<{ old?: SavedDoc }>();
  const [open, setOpen] = useState<SavedDoc>();
  const groups = findDocuments(list, query);
  const add = () => { setNote(undefined); setForm({}); };

  async function remove(d: SavedDoc) {
    if (!confirm(`Delete ${d.name} (${d.owner}) and its ${count(d.files.length, "file")}? It cannot be brought back.`)) return;
    try { await vault.removeDocument(d); setNote({ text: `${d.name} is deleted.` }); } catch (e) { setNote({ text: message(e), bad: true }); }
    setOpen(undefined);
  }

  return (
    <>
      <div className="head">
        <h1>Documents <span className="count">{list.length}</span></h1>
        <button className="primary" onClick={add} aria-label="Add document"><Icon name="plus" />Add<span className="only-wide">document</span></button>
      </div>
      {problem ? <p className="notice bad" role="alert">{problem}</p> : note && <p className={note.bad ? "notice bad" : "notice"} role={note.bad ? "alert" : "status"}>{note.text}</p>}
      {list.length > 0 && <div className="filters"><label>Search<input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, person or number" /></label></div>}
      <div className="folders">
        {groups.map(([owner, items], i) => (
          <section key={owner} className={`folder ${COLOURS[i % COLOURS.length]}`}>
            <div className="papers" aria-hidden="true">{items.slice(0, 3).map((d) => <i key={d.id}>{d.name.slice(0, 2)}</i>)}</div>
            <h2>{owner}</h2>
            <div className="inside">
              <p>{count(items.length, "document")}</p>
              <ul className="entries">
                {items.map((d) => (
                  <li key={d.id}>
                    <div><b>{d.name}</b><small>{[d.kind !== d.name && d.kind !== "Other" && d.kind, count(d.files.length, "file")].filter(Boolean).join(" · ")}</small></div>
                    <div className="actions">
                      <button className="dark" onClick={() => { setNote(undefined); setOpen(d); }} aria-label={`Open ${d.name} of ${owner}`}>Open</button>
                      {d.number && <button onClick={async () => setNote(await copyText(d.number, KINDS[d.kind] || "Number"))} aria-label={`Copy the number of ${d.name} of ${owner}`}>Copy number</button>}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        ))}
      </div>
      {!groups.length && <div className="empty"><Art name="empty" /><p>{list.length ? "No documents match this search." : "No documents yet. Add your company PAN card, founder documents, certificates or any other file."}</p></div>}
      {open && <Sheet d={open} vault={vault} close={() => setOpen(undefined)} edit={() => { setForm({ old: open }); setOpen(undefined); }} remove={() => remove(open)} />}
      {form && <DocumentForm old={form.old} list={list} close={() => setForm(undefined)}
        save={async (d, added, step) => { await vault.saveDocument(d, added, step, form.old); setForm(undefined); setNote({ text: `${d.name} is saved.` }); }} />}
    </>
  );
}

function Sheet({ d, vault, close, edit, remove }: { d: SavedDoc; vault: Vault; close: () => void; edit: () => void; remove: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [files, setFiles] = useState<File[]>(); // opened straight away: phones only allow sharing right after a tap
  const [note, setNote] = useState<Note>();
  const load = () => { setNote(undefined); return Promise.all(d.files.map(vault.openFile)).then(setFiles, (e) => setNote({ text: message(e), bad: true })); };
  useEffect(() => { dialog.current?.showModal(); load(); }, []);

  const canShare = !!files && !!navigator.canShare?.({ files });
  async function share() {
    try { await navigator.share({ files: files!, title: d.name }); }
    catch (e) { if (!(e instanceof DOMException && e.name === "AbortError")) setNote({ text: "Sharing did not work. Press Download, then send the file yourself.", bad: true }); }
  }
  const facts = [["Number", d.number], ["Notes", d.notes]].filter(([, v]) => v);

  return (
    <dialog ref={dialog} className="card viewer" aria-labelledby="document-title" onCancel={(e) => { e.preventDefault(); close(); }} onClick={(e) => { if (e.target === dialog.current) close(); }}>
      <div className="head"><div><h1 id="document-title">{d.name}</h1><small>{d.owner}</small></div><button className="round" onClick={close} aria-label="Close"><Icon name="close" /></button></div>
      {note && <p className={note.bad ? "notice bad" : "notice"} role={note.bad ? "alert" : "status"}>{note.text}</p>}
      {canShare && <button className="primary" onClick={share}><Icon name="share" />Share {files.length > 1 ? `all ${files.length} files` : ""}</button>}
      {facts.length > 0 && (
        <div className="details"><dl>
          {facts.map(([what, value]) => <div key={what}><dt>{what === "Number" ? KINDS[d.kind] || what : what}</dt><dd>{value}</dd><button onClick={async () => setNote(await copyText(value, what))} aria-label={`Copy ${what}`}>Copy</button></div>)}
        </dl></div>
      )}
      {files ? files.map((f, i) => <Shown key={i} file={f} />)
        : note?.bad ? <button onClick={load}>Try again</button> : <p className="hint" role="status">Unlocking {count(d.files.length, "file")}…</p>}
      <div className="actions"><button onClick={edit}>Edit</button><button className="danger" onClick={remove}>Delete</button></div>
    </dialog>
  );
}

function Shown({ file }: { file: File }) {
  const [url, setUrl] = useState<string>();
  const [broken, setBroken] = useState(false);
  const as = broken ? undefined : viewAs(file.type);
  useEffect(() => {
    if (!viewAs(file.type)) return;
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return (
    <figure className="paper-file">
      {url && as === "picture" && <img src={url} alt={file.name} onError={() => setBroken(true)} />}
      {url && as === "pdf" && navigator.pdfViewerEnabled && <iframe src={url} title={file.name} />}
      <figcaption>
        <span>{file.name}<small>{fileSize(file.size)}{!as && ". Download it to see it."}</small></span>
        <span className="actions">
          {url && as && <a href={url} target="_blank" rel="noreferrer" aria-label={`Open ${file.name}`}>Open</a>}
          <button onClick={() => download(file, file.name, "application/octet-stream")} aria-label={`Download ${file.name}`}>Download</button>
        </span>
      </figcaption>
    </figure>
  );
}
