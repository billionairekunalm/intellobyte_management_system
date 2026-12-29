"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { download, getKit, message, saveLetters, supabase } from "../lib/client.ts";
import { addMonths, createPdf, duration, fileName, layout, position, problems, stepOf, STEPS, stipendLine, today, withStipend, type Fonts, type Letter, type Step } from "../lib/letter.ts";
import type { Role } from "../lib/roles.ts";
import LetterSheet from "./letter-sheet";
import Preview from "./preview";
import RolePicker from "./role-picker";
import { DatePick } from "./pickers";

const STIPENDS = { none: "Not mentioned", monthly: "Fixed per month", performance: "Performance based" };
const TITLES: Record<Step, string> = { student: "Student", role: "Role", period: "Internship period", stipend: "Stipend" };

type Note = { text: string; bad?: boolean };

export default function Generator({ roles, refresh }: { roles: Role[]; refresh: () => Promise<void> }) {
  const [role, setRole] = useState<Role>({ department: "", sub: "", title: "", description: "" });
  const [f, setF] = useState(() => ({ student_name: "", email: "", issue_date: today(), start_date: today(), end_date: addMonths(today(), 3) }));
  const [stipend, setStipend] = useState({ kind: "none" as keyof typeof STIPENDS, amount: "" });
  const [fonts, setFonts] = useState<Fonts>();
  const [note, setNote] = useState<Note>();
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<{ letter: Letter; done?: boolean }>();
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    getKit().then((k) => setFonts(k.fonts), (e) => setNote({ text: message(e), bad: true }));
  }, []);

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setF({ ...f, [k]: e.target.value });
    setNote(undefined);
  };
  const line = stipend.kind !== "monthly" ? stipendLine(stipend.kind) : /\d/.test(stipend.amount) ? stipendLine(stipend.amount) : undefined;
  const letter: Letter = { ...f, department: role.department, role_title: role.title, description: withStipend(role.description, line) };
  const missing = problems(letter);
  if (line === undefined) missing.push("Enter the monthly stipend as a number, like 5000");

  const datesOk = f.start_date && f.end_date > f.start_date;
  const view = useMemo(() => {
    // Stand-in wording keeps the preview readable until every field is filled.
    const draft: Letter = {
        ...letter,
        student_name: f.student_name.trim() || "Student Name",
        role_title: role.title || "Your Chosen Role",
        description: withStipend(role.description || "The role description appears here once you choose a role.", line),
        issue_date: f.issue_date || today(),
        start_date: datesOk ? f.start_date : today(),
        end_date: datesOk ? f.end_date : addMonths(today(), 3),
    };
    try {
      return { draft, lines: fonts ? layout(draft, fonts) : [], error: "" };
    } catch (e) {
      return { draft, lines: [], error: message(e) };
    }
  }, [fonts, f, role, line]);

  async function generate() {
    setTried(true);
    setNote(undefined);
    if (missing.length || view.error) {
      const step = missing.length ? stepOf(missing[0]) : "role";
      form.current?.querySelector<HTMLElement>(`.${step} :is(input, textarea, .pick)`)?.focus();
      return;
    }
    setBusy(true);
    try {
      const clean = { ...letter, student_name: f.student_name.trim().replace(/\s+/g, " "), email: f.email.trim() };
      const pdf = await createPdf(clean, (await getKit()).assets);
      await saveLetters([clean]);
      download(pdf as BlobPart, fileName(clean), "application/pdf");
      setSheet({ letter: clean, done: true });
      setTried(false);
    } catch (e) {
      setNote({ text: message(e), bad: true });
    }
    setBusy(false);
  }

  function next() {
    setF({ ...f, student_name: "", email: "" });
    setSheet(undefined);
    requestAnimationFrame(() => { window.scrollTo(0, 0); form.current?.querySelector("input")?.focus(); });
  }

  async function saveRole() {
    const { error } = await supabase.from("custom_roles").upsert({ ...role, description: role.description.trim() }, { onConflict: "title" });
    if (error) return setNote({ text: `The role was not saved: ${error.message}`, bad: true });
    setRole({ ...role, description: role.description.trim() });
    await refresh();
    setNote({ text: `${role.title} is saved and will be used from now on.` });
  }
  const unsaved = role.description.trim().length >= 20 && roles.find((r) => r.title === role.title)?.description !== role.description;

  const open = (Object.keys(STEPS) as Step[]).filter((s) => missing.some((m) => stepOf(m) === s));
  /** One numbered part of the form. The number turns into a tick when nothing in it is missing. */
  const part = (step: Step, children: React.ReactNode) => {
    const wrong = tried ? missing.filter((m) => stepOf(m) === step) : [];
    const ok = !open.includes(step);
    return (
      <fieldset className={`card part-card ${step}`}>
        <legend><i className={ok ? "ok" : ""} aria-hidden="true">{ok ? "✓" : Object.keys(STEPS).indexOf(step) + 1}</i>{TITLES[step]}</legend>
        {children}
        {wrong.length > 0 && <p className="notice bad" role="alert">{wrong.join(". ")}</p>}
      </fieldset>
    );
  };

  return (
    <div className="desk">
      <form ref={form} className="steps" noValidate onSubmit={(e) => { e.preventDefault(); generate(); }}>
        <div className="make">
          <div>
            <h1>Create a letter</h1>
            <p>{open.length ? `Still to fill: ${open.map((s) => TITLES[s].toLowerCase()).join(" and ")}` : "Everything is filled in"}</p>
            <button type="button" className="see" onClick={() => setSheet({ letter: view.draft })}>See the letter</button>
          </div>
          <button type="button" className="thumb" tabIndex={-1} aria-hidden="true" onClick={() => setSheet({ letter: view.draft })}><Preview lines={view.lines} /></button>
        </div>
        {part("student", (
          <div className="two">
            <label>Full name<input value={f.student_name} onChange={set("student_name")} maxLength={100} autoComplete="off" autoCapitalize="words" enterKeyHint="next" /></label>
            <label>Email<input type="email" value={f.email} onChange={set("email")} maxLength={200} autoComplete="off" /></label>
          </div>
        ))}
        {part("role", (
          <>
            <RolePicker roles={roles} value={role} pick={(r) => { setRole(r); setNote(undefined); }} />
            {role.title && (
              <details>
                <summary>Edit what the letter says</summary>
                <textarea aria-label="Role description" rows={9} maxLength={2000} value={role.description} onChange={(e) => setRole({ ...role, description: e.target.value })} />
                {unsaved && <button type="button" onClick={saveRole}>Save {role.title} for future letters</button>}
              </details>
            )}
          </>
        ))}
        {part("period", (
          <>
            <div className="lengths" role="group" aria-label="Set the length">
              {[1, 2, 3, 6, 12].map((n) => {
                const end = f.start_date && addMonths(f.start_date, n);
                return (
                  <button type="button" key={n} disabled={!end} aria-pressed={!!end && f.end_date === end} onClick={() => setF({ ...f, end_date: end })}>
                    <b>{n}</b> {n === 1 ? "month" : "months"}
                  </button>
                );
              })}
            </div>
            <div className="two pair">
              <DatePick label="From" value={f.start_date} ahead onChange={(start) => {
                // Moving the start keeps the chosen length, so the end date never has to be worked out again.
                const n = f.start_date && [1, 2, 3, 6, 12].find((n) => addMonths(f.start_date, n) === f.end_date);
                setF({ ...f, start_date: start, end_date: start && n ? addMonths(start, n) : f.end_date }); setNote(undefined);
              }} />
              <DatePick label="To" value={f.end_date} min={f.start_date} ahead onChange={(end_date) => { setF({ ...f, end_date }); setNote(undefined); }} />
            </div>
            <div className="two pair">
              <DatePick label="Date on the letter" value={f.issue_date} onChange={(issue_date) => { setF({ ...f, issue_date }); setNote(undefined); }} />
              {datesOk && <p className="lasts">The letter will say <b>{duration(f.start_date, f.end_date)}</b></p>}
            </div>
          </>
        ))}
        {part("stipend", (
          <>
            <div className="lengths three" role="group" aria-label="Stipend in the letter">
              {(Object.keys(STIPENDS) as (keyof typeof STIPENDS)[]).map((kind) => (
                <button type="button" key={kind} aria-pressed={stipend.kind === kind} onClick={() => { setStipend({ ...stipend, kind }); setNote(undefined); }}>
                  {STIPENDS[kind]}
                </button>
              ))}
            </div>
            {stipend.kind === "monthly" && (
              <label>Amount per month (₹)
                <input className="money" inputMode="numeric" value={stipend.amount} maxLength={12} placeholder="5000" autoComplete="off" onChange={(e) => { setStipend({ ...stipend, amount: e.target.value }); setNote(undefined); }} />
              </label>
            )}
          </>
        ))}
        {view.error && <p className="notice bad" role="alert">{view.error}</p>}
        {note && <p className={note.bad ? "notice bad" : "notice"} role={note.bad ? "alert" : "status"}>{note.text}</p>}
        <button className="primary" disabled={busy || !fonts}>{busy ? "Creating…" : "Create letter"}</button>
      </form>
      <section aria-label="Preview" className="preview">
        <Preview lines={view.lines} />
        {role.title && <p className="hint">{position(role.title)}, A4</p>}
      </section>
      {sheet && (
        <LetterSheet letter={sheet.letter} draft={!sheet.done} title={sheet.done ? `${sheet.letter.student_name}’s letter is ready` : "Your letter so far"}
          close={() => setSheet(undefined)} next={sheet.done ? next : undefined} />
      )}
    </div>
  );
}
