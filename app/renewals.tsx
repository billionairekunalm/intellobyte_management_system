"use client";
import { useEffect, useRef, useState } from "react";
import { loadBills } from "../lib/bill-store.ts";
import { standing, type Bill } from "../lib/bills.ts";
import { download, message } from "../lib/client.ts";
import { rupees } from "../lib/expenses.ts";
import { longDate, today } from "../lib/letter.ts";
import { daysAway, phoneDigits, type Project } from "../lib/projects.ts";
import { deleteRenewal, loadRenewals, saveRenewal } from "../lib/renewal-store.ts";
import { active, calendar, clientMessage, costFor, daysTo, GROUPS, groupOf, KINDS, once, SOON, soon, span, type Renewal } from "../lib/renewals.ts";
import { DateTile } from "./date-tile";
import { Art, Icon } from "./icons";
import { loadProjects } from "./projects";
import { RenewalForm, RenewedForm } from "./renewal-form";
import type { Note } from "./vault";

const DAY: Record<keyof typeof GROUPS, string> = { late: "bad", soon: "wait", next: "good", later: "good", stopped: "off" };
/** How near it is, like "in 12 days". */
export function Due({ r, day }: { r: Renewal; day: string }) {
  const g = groupOf(r, day), n = daysTo(r.due_on, day);
  return <span className={`stand ${DAY[g]}`}>{g === "stopped" ? "Stopped" : n > 91 ? `in ${Math.round(n / 30.4)} months` : daysAway(r.due_on, day)}</span>;
}
/** One line of a list. `open` makes the whole line a button. */
export function RenewalRow({ r, day, open, children }: { r: Renewal; day: string; open: () => void; children?: React.ReactNode }) {
  return (
    <li>
      <DateTile date={r.due_on} colour={groupOf(r, day) === "late" ? "coral" : "pink"} />
      <div><button className="cover" onClick={open} aria-label={`Open ${KINDS[r.kind]} ${r.name}`}>{r.name}</button><small>{KINDS[r.kind]}, {r.own ? "our own" : r.client_name}</small>{children}</div>
      <div className="worth">{(r.price || r.cost) && <b className="sum">{rupees(r.price ?? r.cost!)}</b>}<Due r={r} day={day} /></div>
    </li>
  );
}

/** `ask` opens the form straight away: true, the id of the client's project, or "open:" and the id of a renewal to show. */
export default function Renewals({ ask, go }: { ask: boolean | string; go: (tab: "bills" | "projects", add?: string) => void }) {
  const [list, setList] = useState<Renewal[]>();
  const [projects, setProjects] = useState<Project[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [whose, setWhose] = useState<"" | "client" | "own">("");
  const [query, setQuery] = useState("");
  const [form, setForm] = useState<{ old?: Renewal; start?: Project }>();
  const [renewing, setRenewing] = useState<Renewal>();
  const [open, setOpen] = useState<string>();
  const [note, setNote] = useState<Note>();
  const fail = (e: unknown) => setNote({ text: message(e), bad: true });
  const refresh = async () => { const [r, p, b] = await Promise.all([loadRenewals(), loadProjects(), loadBills()]); setList(r); setProjects(p); setBills(b); return p; };
  useEffect(() => {
    refresh().then((p) => { if (ask === true) setForm({}); else if (ask && ask.startsWith("open:")) setOpen(ask.slice(5)); else if (ask) setForm({ start: p.find((x) => x.id === ask) }); }, fail);
  }, []);

  const alert = note && <p className={note.bad ? "notice bad" : "notice"} role={note.bad ? "alert" : "status"}>{note.text}</p>;
  if (!list) return <section className="card"><h1>Renewals</h1>{alert ?? <p className="hint">Loading…</p>}{note?.bad && <button className="link" onClick={() => { setNote(undefined); refresh().catch(fail); }}>Try again</button>}</section>;

  const day = today(), near = soon(list, day), late = near.filter((r) => r.due_on < day).length, own = list.filter((r) => r.own), live = active(list);
  const q = query.trim().toLowerCase();
  const shown = list.filter((r) => (!whose || r.own === (whose === "own")) && `${r.name} ${KINDS[r.kind]} ${r.client_name} ${r.provider} ${projects.find((p) => p.id === r.project_id)?.name ?? ""}`.toLowerCase().includes(q)).sort((a, b) => a.due_on.localeCompare(b.due_on));
  const now = open ? list.find((r) => r.id === open) : undefined;
  const put = (r: Renewal) => setList((l) => [r, ...(l ?? []).filter((x) => x.id !== r.id)]);
  const start = (f: typeof form) => { setNote(undefined); setOpen(undefined); setForm(f); };

  async function change(r: Renewal, to: Partial<Renewal>, text: string) {
    try { put(await saveRenewal({ ...r, ...to }, r)); setNote({ text }); } catch (e) { fail(e); }
    setOpen(undefined);
  }
  async function remove(r: Renewal) {
    if (!confirm(`Delete ${KINDS[r.kind].toLowerCase()} ${r.name} and its history? This cannot be undone.`)) return;
    try { await deleteRenewal(r); setList(list!.filter((x) => x.id !== r.id)); setNote({ text: `${r.name} is deleted.` }); } catch (e) { fail(e); }
    setOpen(undefined);
  }
  const toCalendar = (some: Renewal[], name: string) => download(calendar(some), `${name.replace(/[^\w.-]+/g, "-")}.ics`, "text/calendar");

  return (
    <div className="stack">
      <section className="hero pink">
        <div className="head"><h1>Renewals</h1><button className="primary" onClick={() => start({})}><Icon name="plus" />Add renewal</button></div>
        <div className="figure">
          <p>Late or due in the next {SOON} days</p>
          <p className="huge" style={{ "--n": 2 } as React.CSSProperties}>{near.length}</p>
          <p>{late > 0 && <><b>{late} late</b>. </>}{near.length ? <>You pay <b>{rupees(once(near, "cost"))}</b>, clients pay you <b>{rupees(once(near, "price"))}</b></> : list.length ? "Nothing needs you now" : "Add the first one to be reminded"}</p>
        </div>
        <div className="flow year">
          <h2>In one year</h2>
          <dl><div><dt>Clients pay you</dt><dd>{rupees(costFor(list, "price", 12))}</dd></div><div><dt>You pay</dt><dd>{rupees(costFor(list, "cost", 12))}</dd></div></dl>
          {own.length > 0 && <p>Our own tools cost <b className="keep">{rupees(costFor(own, "cost", 1))}</b> a month</p>}
          {live.length > 0 && <div className="chips"><button onClick={() => { toCalendar(live, "IntelloByte-renewals"); setNote({ text: "The calendar file is downloaded. Open it on your phone, and your calendar will remind you. Do this again when you add or change renewals." }); }}><Icon name="renewals" />Add to my calendar</button></div>}
        </div>
        <Art name="renewals" />
      </section>
      {alert}
      {list.length > 0 && (
        <div className="tools">
          <div className="switch" role="group" aria-label="Whose">{([["", "All"], ["client", "Clients"], ["own", "Our own"]] as const).map(([k, label]) => <button key={k} aria-pressed={whose === k} onClick={() => setWhose(k)}>{label} {k ? list.filter((r) => r.own === (k === "own")).length : list.length}</button>)}</div>
          <label><span className="sr">Search renewals</span><input type="search" value={query} placeholder="Search name, client or company" onChange={(e) => setQuery(e.target.value)} /></label>
        </div>
      )}
      {(Object.keys(GROUPS) as (keyof typeof GROUPS)[]).map((g) => {
        const some = shown.filter((r) => groupOf(r, day) === g);
        return some.length > 0 && (
          <section className="card" key={g}>
            <h2>{GROUPS[g]} <small className="tally">{some.length}</small></h2>
            <ul className="entries sent bill-list" aria-label={GROUPS[g]}>{some.map((r) => <RenewalRow key={r.id} r={r} day={day} open={() => { setNote(undefined); setOpen(r.id); }}><small>Every {span(r.every).replace(/^1 /, "")}{r.auto ? ", by itself" : ""}{r.provider && `, ${r.provider}`}</small></RenewalRow>)}</ul>
          </section>
        );
      })}
      {!shown.length && <div className="empty"><Art name="empty" /><p>{list.length ? "Nothing matches." : "Add your clients’ domains, hosting, SSL and yearly maintenance, and the tools you pay for. You will see here what is due."}</p></div>}
      {now && <RenewalSheet r={now} day={day} project={projects.find((p) => p.id === now.project_id)} bills={bills} close={() => setOpen(undefined)} edit={() => start({ old: now })} renew={() => { setOpen(undefined); setRenewing(now); }} invoice={() => go("bills", `renewal:${now.id}`)} remove={() => remove(now)}
        toCalendar={() => toCalendar([now], now.name)} stop={() => change(now, { status: now.status === "active" ? "stopped" : "active" }, now.status === "active" ? `${now.name} is stopped. You will not be reminded.` : `${now.name} is active again.`)}
        undo={() => { const [last, ...rest] = now.history; if (confirm(`Go back to ${longDate(last.due_on)}? ${last.cost ? "If the cost was added to Expenses, delete it there too." : ""}`)) change(now, { due_on: last.due_on, day: last.day, history: rest }, `${now.name} is due on ${longDate(last.due_on)} again.`); }} />}
      {form && <RenewalForm old={form.old} start={form.start} projects={projects} all={list} close={() => setForm(undefined)} saved={(r) => { put(r); setForm(undefined); setNote({ text: `${r.name} is saved. It is due on ${longDate(r.due_on)}.` }); }} />}
      {renewing && <RenewedForm r={renewing} close={() => setRenewing(undefined)} saved={(r, warning) => { put(r); setRenewing(undefined); setNote(warning ? { text: warning, bad: true } : { text: `${r.name} is renewed. The next date is ${longDate(r.due_on)}.` }); }} />}
    </div>
  );
}

function RenewalSheet({ r, day, project, bills, close, edit, renew, invoice, remove, stop, undo, toCalendar }: {
  r: Renewal; day: string; project?: Project; bills: Bill[]; close: () => void; edit: () => void; renew: () => void; invoice: () => void; remove: () => void; stop: () => void; undo: () => void; toCalendar: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const phone = phoneDigits(r.client_phone), words = clientMessage(r, day), on = r.status === "active";
  const bill = (due: string) => bills.find((b) => b.kind === "invoice" && b.status !== "cancelled" && b.data.renewal?.id === r.id && b.data.renewal.due_on === due);
  const made = bill(r.due_on), at = made && standing(made, bills, day);
  return (
    <dialog ref={dialog} className="card" aria-labelledby="sheet-title" onCancel={(e) => { e.preventDefault(); close(); }} onClick={(e) => { if (e.target === dialog.current) close(); }}>
      <div className="head"><div><h1 id="sheet-title" className="wraps">{r.name}</h1><small>{KINDS[r.kind]}, {r.own ? "our own" : r.client_name}{project && project.name !== r.client_name && `, ${project.name}`}</small></div><button className="round" onClick={close} aria-label="Close"><Icon name="close" /></button></div>
      <p><Due r={r} day={day} /> {longDate(r.due_on)}</p>
      <dl className="adds">
        <div><dt>Renews every</dt><dd>{span(r.every).replace(/^1 /, "")}{r.auto && ", by itself"}</dd></div>
        {!r.own && <div><dt>Client pays you</dt><dd>{r.price ? rupees(r.price) : "Nothing"}</dd></div>}
        <div><dt>You pay</dt><dd>{r.cost ? rupees(r.cost) : "Nothing"}</dd></div>
        {r.provider && <div><dt>{r.own ? "Paid to" : "Bought from"}</dt><dd>{r.provider}</dd></div>}
        {made && <div><dt>Invoice {made.number}</dt><dd><span className={`stand ${at!.tone}`}>{at!.text}</span></dd></div>}
      </dl>
      {r.notes && <p className="wraps lines">{r.notes}</p>}
      {on && <button className="primary" onClick={renew}>Mark as renewed</button>}
      <div className="chips">
        {on && !r.own && !!r.price && !made && <button onClick={invoice}>Make invoice</button>}
        {on && phone && <a className="chip" href={`https://wa.me/${phone}?text=${encodeURIComponent(words)}`} target="_blank" rel="noreferrer">WhatsApp reminder</a>}
        {on && <button onClick={toCalendar}>Add to calendar</button>}
        <button onClick={edit}>Edit</button>
        <button onClick={stop}>{on ? "Stop" : "Start again"}</button>
        <button className="danger" onClick={remove}>Delete</button>
      </div>
      {on && !r.own && !phone && <p className="hint">Add the client’s phone number to send a WhatsApp reminder.</p>}
      {r.history.length > 0 && (
        <section><div className="head"><h2>Renewed before</h2><button onClick={undo}>Undo last</button></div>
          <ul className="entries sent two-col">{r.history.map((h, i) => { const b = bill(h.due_on), s = b && standing(b, bills, day); return <li key={i}><div><b>{longDate(h.due_on)}</b><small>Renewed on {longDate(h.on)}</small>{b && <small>Invoice {b.number}, {s!.text.toLowerCase()}</small>}</div><div className="worth">{h.cost && <small>You paid {rupees(h.cost)}</small>}{h.price && <small>Client {rupees(h.price)}</small>}</div></li>; })}</ul></section>
      )}
    </dialog>
  );
}
