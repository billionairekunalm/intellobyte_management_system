"use client";
import { useEffect, useState } from "react";
import { download, getKit, message, supabase, type SavedLetter } from "../lib/client.ts";
import { createPdf, duration, fileName, longDate } from "../lib/letter.ts";
import { DateTile } from "./date-tile";
import { Art, Icon } from "./icons";
import LetterSheet from "./letter-sheet";

export default function History() {
  const [letters, setLetters] = useState<SavedLetter[]>();
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [open, setOpen] = useState<SavedLetter>();

  useEffect(() => {
    // ponytail: newest 1000 letters, searched in the browser. Add server-side search and paging beyond that.
    supabase.from("letters").select("*").order("created_at", { ascending: false }).limit(1000)
      .then(({ data, error }) => (error ? setError(error.message) : setLetters(data)));
  }, []);

  async function again(l: SavedLetter) {
    try {
      download((await createPdf(l, (await getKit()).assets)) as BlobPart, fileName(l), "application/pdf");
    } catch (e) {
      setError(message(e));
    }
  }

  async function remove(l: SavedLetter) {
    if (!confirm(`Delete the saved letter for ${l.student_name}? This cannot be undone.`)) return;
    setOpen(undefined);
    const { error } = await supabase.from("letters").delete().eq("id", l.id);
    if (error) setError(error.message);
    else setLetters((all) => all?.filter((x) => x.id !== l.id));
  }

  const q = query.trim().toLowerCase();
  const shown = (letters ?? []).filter((l) => `${l.student_name} ${l.email} ${l.role_title} ${l.department}`.toLowerCase().includes(q));
  const months = [...new Set(shown.map((l) => l.issue_date.slice(0, 7)))].sort().reverse().map((m) => [m, shown.filter((l) => l.issue_date.startsWith(m))] as const);
  return (
    <div className="stack">
      <div className="make">
        <div><h1>Letter history</h1><p>{letters ? `${letters.length} letter${letters.length === 1 ? "" : "s"} made. Press one to see it or send it.` : error ? "" : "Loading…"}</p></div>
        {!!letters?.length && <label><span className="sr">Search letters</span><input type="search" value={query} placeholder="Search name, email or role" onChange={(e) => setQuery(e.target.value)} /></label>}
      </div>
      {error && <p className="notice bad" role="alert">{error}</p>}
      {letters?.length === 0 && <div className="empty"><Art name="empty" /><p>No letters yet. Every letter you create is saved here.</p></div>}
      {months.map(([month, items]) => (
        <section className="card" key={month}>
          <h2>{longDate(`${month}-01`).slice(2)} <span className="hint">{items.length}</span></h2>
          <ul className="entries sent" aria-label="Letters">
            {items.map((l) => (
              <li key={l.id}>
                <DateTile date={l.issue_date} colour="peri" />
                <div><button className="cover" onClick={() => setOpen(l)}>{l.student_name}</button><small>{l.role_title}</small><small>{duration(l.start_date, l.end_date)} from {longDate(l.start_date)}</small></div>
                <button className="round quick-save" onClick={() => again(l)} aria-label={`Download letter for ${l.student_name}`}><Icon name="download" /></button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {!!letters?.length && !shown.length && <p className="hint">No letters match “{query}”.</p>}
      {open && <LetterSheet key={open.id} letter={open} title={open.student_name} close={() => setOpen(undefined)} remove={() => remove(open)} />}
    </div>
  );
}
