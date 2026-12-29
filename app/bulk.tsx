"use client";
import { useState } from "react";
import { parseCsv, toRows, type Row } from "../lib/bulk.ts";
import { download, getKit, message, saveLetters } from "../lib/client.ts";
import { addMonths, createPdf, duration, fileName, layout, problems, stipendLine, today, withStipend, type Letter } from "../lib/letter.ts";
import { findRole, type Role } from "../lib/roles.ts";
import { Art } from "./icons";

const SAMPLE =
  "Name,Email,Role,Start Date,End Date,Stipend\r\n" +
  "Asha Rao,asha@example.com,Software Developer,15/10/2026,15/01/2027,5000\r\n" +
  "Rohan Mehta,rohan@example.com,PCB Design Engineer,15/10/2026,15/01/2027,Performance based\r\n";

type Student = Row & { id: string };

export default function Bulk({ roles, history }: { roles: Role[]; history: () => void }) {
  const [rows, setRows] = useState<Student[]>([]);
  const [d, setD] = useState(() => ({ role: "", stipend: "", start: today(), end: addMonths(today(), 3), issue: today() }));
  const [note, setNote] = useState<{ text: string; bad?: boolean; made?: boolean }>();
  const [progress, setProgress] = useState("");

  async function read(file?: File) {
    if (!file) return;
    setNote(undefined);
    setRows([]);
    try {
      let cells: unknown[][];
      if (/\.xlsx$/i.test(file.name)) cells = await (await import("read-excel-file/browser")).readSheet(file);
      else if (/\.(csv|tsv|txt)$/i.test(file.name)) cells = parseCsv(await file.text());
      else throw new Error("Please upload an Excel (.xlsx) or CSV file.");
      const found = toRows(cells);
      if (!found.length) throw new Error("No students were found below the column names.");
      setRows(found.map((r) => ({ ...r, id: crypto.randomUUID() })));
    } catch (e) {
      setNote({ text: message(e), bad: true });
    }
  }

  const items = rows.map((r) => {
    const title = r.role || d.role, role = title ? findRole(roles, title) : undefined;
    const line = stipendLine(r.stipend || d.stipend);
    const letter: Letter = {
      student_name: r.name.trim().replace(/\s+/g, " "), email: r.email.trim(),
      department: role?.department ?? "", role_title: role?.title ?? "", description: withStipend(role?.description ?? "", line),
      issue_date: d.issue, start_date: r.start || d.start, end_date: r.end || d.end,
    };
    const issues = problems(letter).map((p) => (p === "Choose a role" && title ? `No role called “${title}”` : p));
    if (line === undefined) issues.push("Stipend must be a monthly amount, “Performance based” or “None”");
    return { letter, issues };
  });
  const ready = items.filter((i) => !i.issues.length).map((i) => i.letter);

  const edit = (id: string, k: keyof Row, v: string) => setRows(rows.map((r) => (r.id === id ? { ...r, [k]: v } : r)));
  const bad = items.length - ready.length;
  function showBad() {
    const el = document.querySelector<HTMLDetailsElement>(".student-row.wrong");
    if (el) { el.open = true; el.scrollIntoView({ block: "center", behavior: "smooth" }); }
  }

  async function generate() {
    setNote(undefined);
    setProgress("Starting…");
    try {
      const { assets, fonts } = await getKit();
      for (const l of ready) {
        try { layout(l, fonts); } catch (e) { throw new Error(`${l.student_name}: ${message(e)}`); }
      }
      const zip = new (await import("jszip")).default();
      for (const [i, l] of ready.entries()) {
        setProgress(`Letter ${i + 1} of ${ready.length}…`);
        let name = fileName(l);
        for (let n = 2; zip.file(name); n++) name = fileName(l).replace(".pdf", `_${n}.pdf`);
        zip.file(name, await createPdf(l, assets));
      }
      const blob = await zip.generateAsync({ type: "blob" });
      await saveLetters(ready);
      download(blob, `Internship_Letters_${today()}.zip`, "application/zip");
      const left = rows.filter((_, i) => items[i].issues.length);
      setRows(left); // finished rows leave the table, so pressing again cannot duplicate them
      setNote({ made: true, text: `${ready.length} letter${ready.length === 1 ? "" : "s"} downloaded and saved in History.${left.length ? ` ${left.length} still to fix.` : ""}` });
    } catch (e) {
      setNote({ text: message(e), bad: true });
    }
    setProgress("");
  }

  return (
    <div className="stack many">
      <div className="make">
        <div>
          <h1>Upload many students</h1>
          <p>{rows.length ? `${rows.length} student${rows.length === 1 ? "" : "s"} in your file` : "One Excel file, all the letters at once"}</p>
        </div>
        {rows.length > 0 && <button type="button" className="see" onClick={() => { if (confirm("Remove these students and choose another file?")) { setRows([]); setNote(undefined); } }}>Choose another file</button>}
      </div>
      <datalist id="all-roles">{roles.map((r) => <option key={r.title} value={r.title}>{r.department}</option>)}</datalist>
      <datalist id="stipends"><option value="Performance based" /><option value="None" /></datalist>
      {note && <p className={note.bad ? "notice bad" : "notice"} role={note.bad ? "alert" : "status"}>{note.text} {note.made && <button className="link" onClick={history}>Open History to share them</button>}</p>}
      {!rows.length ? (
        <>
          <label className="drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); read(e.dataTransfer.files[0]); }}>
            <Art name="letters" />
            <input className="sr" type="file" accept=".xlsx,.csv,.tsv,.txt" onChange={(e) => { read(e.target.files?.[0]); e.target.value = ""; }} />
            <span className="primary">Choose Excel or CSV file</span>
            <span className="only-wide">or drop it here</span>
          </label>
          <section className="card">
            <h2>What the file needs</h2>
            <dl className="needs"><dt>Must have</dt><dd>Name, Email</dd><dt>Can have</dt><dd>Role, Start Date, End Date, Stipend</dd></dl>
            <p className="hint">If something is blank, you can fill it for everyone in the next step. For Stipend, write a monthly amount, Performance based or None.</p>
            <div className="chips"><button onClick={() => download("\uFEFF" + SAMPLE, "students-sample.csv", "text/csv")}>Download a sample file</button></div>
          </section>
        </>
      ) : (
        <>
          <section className="card">
            <h2>Use these when a student’s cell is blank</h2>
            <div className="five">
              <label>Role<input list="all-roles" value={d.role} onChange={(e) => setD({ ...d, role: e.target.value })} placeholder="Search" /></label>
              <label>Stipend<input list="stipends" maxLength={40} value={d.stipend} onChange={(e) => setD({ ...d, stipend: e.target.value })} placeholder="None" /></label>
              <label>From<input type="date" value={d.start} onChange={(e) => setD({ ...d, start: e.target.value })} /></label>
              <label>To<input type="date" value={d.end} onChange={(e) => setD({ ...d, end: e.target.value })} /></label>
              <label>Date on the letters<input type="date" value={d.issue} onChange={(e) => setD({ ...d, issue: e.target.value })} /></label>
            </div>
          </section>
          <section className="card">
            <div className="head"><h2>{ready.length} ready{bad > 0 && `, ${bad} to fix`}</h2>{bad > 0 && <button type="button" onClick={showBad}>Show what to fix</button>}</div>
            <div className="students">
              {rows.map((r, i) => <StudentRow key={r.id} r={r} d={d} {...items[i]} edit={(k, v) => edit(r.id, k, v)} remove={() => setRows(rows.filter((x) => x.id !== r.id))} />)}
            </div>
          </section>
          <button className="primary" disabled={!ready.length || !!progress} onClick={generate}>
            {progress || `Create ${ready.length} letter${ready.length === 1 ? "" : "s"}`}
          </button>
        </>
      )}
    </div>
  );
}

/** One line per student. Those with a problem start open, with the boxes to fix it. */
function StudentRow({ r, d, letter, issues, edit, remove }: { r: Student; d: { role: string; stipend: string; start: string; end: string }; letter: Letter; issues: string[]; edit: (k: keyof Row, v: string) => void; remove: () => void }) {
  const [open] = useState(issues.length > 0); // only where it starts: it must not close by itself while someone is typing
  return (
    <details className={issues.length ? "student-row wrong" : "student-row"} open={open}>
      <summary>
        <i aria-hidden="true">{issues.length ? "!" : "✓"}</i>
        <span><b>{letter.student_name || "No name"}</b><small>{issues.length ? <em>{issues.join(". ")}</em> : `${letter.role_title}, ${duration(letter.start_date, letter.end_date)}`}</small></span>
        <span className="hint">Edit</span>
      </summary>
      <div className="five">
        <label>Name<input maxLength={100} value={r.name} onChange={(e) => edit("name", e.target.value)} /></label>
        <label>Email<input type="email" value={r.email} onChange={(e) => edit("email", e.target.value)} /></label>
        <label>Role<input list="all-roles" value={r.role} placeholder={d.role} onChange={(e) => edit("role", e.target.value)} /></label>
        <label>Stipend<input list="stipends" maxLength={40} value={r.stipend} placeholder={d.stipend || "None"} onChange={(e) => edit("stipend", e.target.value)} /></label>
        <label>From<input type="date" value={r.start || d.start} onChange={(e) => edit("start", e.target.value)} /></label>
        <label>To<input type="date" value={r.end || d.end} onChange={(e) => edit("end", e.target.value)} /></label>
      </div>
      <button type="button" className="danger" onClick={remove}>Leave this student out</button>
    </details>
  );
}
