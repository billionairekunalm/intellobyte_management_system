"use client";
import { useEffect, useState } from "react";
import { download, getKit, message, supabase, type SavedLetter } from "../lib/client.ts";
import { COMPANY, createPdf, fileName, position, slashDate } from "../lib/letter.ts";
import { DateTile } from "./date-tile";
import { Art } from "./icons";

const mail = (l: SavedLetter) => {
  const subject = `Internship Offer Letter - ${COMPANY}`;
  const body = `Dear ${l.student_name},\n\nCongratulations! Please find attached your offer letter for the position of ${position(l.role_title)} at ${COMPANY}.\n\nRegards,\n${COMPANY}`;
  return `mailto:${encodeURIComponent(l.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
};

export default function History() {
  const [letters, setLetters] = useState<SavedLetter[]>();
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");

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
    const { error } = await supabase.from("letters").delete().eq("id", l.id);
    if (error) setError(error.message);
    else setLetters((all) => all?.filter((x) => x.id !== l.id));
  }

  const q = query.trim().toLowerCase();
  const shown = (letters ?? []).filter((l) => `${l.student_name} ${l.email} ${l.role_title} ${l.department}`.toLowerCase().includes(q));
  return (
    <section className="card">
      <h1>Letter history</h1>
      {error && <p className="notice bad" role="alert">{error}</p>}
      {!letters && !error && <p className="hint">Loading…</p>}
      {letters?.length === 0 && <div className="empty"><Art name="empty" /><p>No letters yet. Every letter you generate is saved here.</p></div>}
      {!!letters?.length && (
        <>
          <label><span className="sr">Search letters</span><input type="search" value={query} placeholder="Search name, email or role" onChange={(e) => setQuery(e.target.value)} /></label>
          <ul className="entries" aria-label="Letters">
            {shown.map((l) => (
              <li key={l.id}>
                <DateTile date={l.issue_date} colour="peri" />
                <div><b>{l.student_name}</b><small>{l.role_title}, {l.department}</small><small>{l.email}</small></div>
                <small className="sum">{slashDate(l.start_date)} to {slashDate(l.end_date)}</small>
                <div className="actions">
                  <button onClick={() => again(l)}>Download</button>
                  <a href={mail(l)} title="Opens your email app. Attach the downloaded PDF.">Write email</a>
                  <button className="danger" onClick={() => remove(l)} aria-label={`Delete letter for ${l.student_name}`}>Delete</button>
                </div>
              </li>
            ))}
          </ul>
          {!shown.length && <p className="hint">No letters match “{query}”.</p>}
        </>
      )}
    </section>
  );
}
