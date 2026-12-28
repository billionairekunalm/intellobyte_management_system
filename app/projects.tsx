"use client";
import { useEffect, useRef, useState } from "react";
import { message, supabase } from "../lib/client.ts";
import { parseAmount, rupees } from "../lib/expenses.ts";
import { longDate, today } from "../lib/letter.ts";
import { byName, daysAway, loginsOf, pending, phoneDigits, received, schedule, STATUS, sum, unpaid, type Payment, type Project } from "../lib/projects.ts";
import { webLink } from "../lib/vault.ts";
import AccountForm from "./account-form";
import { COLOURS } from "./date-tile";
import { Art, Icon } from "./icons";
import ProjectForm, { type Draft } from "./project-form";
import { copyText, Login, UnlockForm, type Note, type Saved, type Vault } from "./vault";

export async function loadProjects(): Promise<Project[]> {
  // ponytail: one page of 1000 projects, add paging like loadExpenses if a company ever has more.
  const { data, error } = await supabase.from("projects").select("id, rev, name, handled_by, client_name, client_phone, link, status, amount, ends_on, finished_on, plan, payments, accounts, notes").order("created_at", { ascending: false }).range(0, 999);
  if (error?.code === "PGRST205") throw new Error("Projects are not switched on in Supabase yet. Run supabase/projects.sql in the SQL Editor, then refresh this page.");
  if (error?.code === "42703") throw new Error("Projects need a small update in Supabase. Run supabase/projects-2.sql in the SQL Editor, then refresh this page.");
  if (error) throw error;
  return data as Project[];
}

type Open = { form: "project"; old?: Project; status?: Project["status"] } | { form: "login"; project: Project; old?: Saved } | { form: "attach"; project: Project };

export default function Projects({ vault, go }: { vault: Vault; go: (tab: "accounts") => void }) {
  const [projects, setProjects] = useState<Project[]>();
  const [open, setOpen] = useState<Open>();
  const [shown, setShown] = useState<string>(); // the project whose details are open
  const [status, setStatus] = useState<Project["status"] | "">("live");
  const [query, setQuery] = useState("");
  const [note, setNote] = useState<Note>();
  const [busy, setBusy] = useState(false);
  const fail = (e: unknown) => setNote({ text: message(e), bad: true });
  const refresh = async () => setProjects(await loadProjects());
  useEffect(() => { refresh().catch(fail); }, []);

  /** Throws when it was not saved, so an open form keeps everything typed in it. */
  async function save(p: Draft, old?: Project) {
    let accounts = p.accounts;
    if (old && old.name !== p.name && vault.locks) {
      // Logins found by the project's name are attached by hand first, so a new name does not lose them.
      if (!vault.open) throw new Error("Open the vault under Logins first, so this project keeps its logins under the new name.");
      accounts = loginsOf(old, vault.list).map((a) => a.id);
    }
    const row = { name: p.name, handled_by: p.handled_by, plan: p.plan, finished_on: p.finished_on, client_name: p.client_name, client_phone: p.client_phone, link: p.link, status: p.status, amount: p.amount, ends_on: p.ends_on, payments: p.payments, accounts, notes: p.notes };
    const { data, error } = old
      ? await supabase.from("projects").update({ ...row, rev: old.rev + 1 }).eq("id", old.id).eq("rev", old.rev).select("id")
      : await supabase.from("projects").insert(row).select("id");
    if (error) throw error.code === "23505" ? new Error("You already have a project with this name.") : error;
    if (!data.length) throw new Error("This project was changed or deleted on another device. Refresh the page, then try again.");
    await refresh().catch(fail);
  }

  /** One-tap changes on a card. Says whether it was saved. */
  async function quick(p: Project, change: Partial<Project>, text: string) {
    setBusy(true);
    try { await save({ ...p, ...change }, p); setNote({ text }); return true; } catch (e) { fail(e); return false; } finally { setBusy(false); }
  }

  async function pay(p: Project, index: number) {
    const x = p.payments[index], paid = !x.paid_on, open = p.plan === "open";
    if (!paid && !confirm(open ? `Remove the ${rupees(x.amount)} payment?` : `Mark ${rupees(x.amount)} as not paid?`)) return;
    const payments = open ? p.payments.filter((_, i) => i !== index) : p.payments.map((y, i) => (i === index ? { ...y, paid_on: paid ? today() : null } : y));
    await quick(p, { payments }, `${rupees(x.amount)} from ${p.name} is ${open ? "removed" : paid ? "marked paid" : "marked not paid"}.`);
  }

  async function receive(p: Project, amount: number, paid_on: string) {
    const payments = [...p.payments, { amount, due_on: "", paid_on }].sort((a, b) => a.paid_on!.localeCompare(b.paid_on!));
    return quick(p, { payments }, `${rupees(amount)} from ${p.name} is added.`);
  }

  async function finish(p: Project) {
    const left = pending(p);
    if (!confirm(`Mark ${p.name} as finished today?${left > 0 ? ` ${rupees(left)} is still to receive, and will stay in your total.` : ""}`)) return;
    await quick(p, { status: "done", finished_on: today() }, `${p.name} is finished. You can find it under Finished.`);
  }

  async function remove(p: Project) {
    if (!confirm(`Delete ${p.name} and its payment record? This cannot be undone. Its logins stay in Accounts.`)) return;
    const { error } = await supabase.from("projects").delete().eq("id", p.id);
    if (error) return fail(error);
    setNote({ text: `${p.name} is deleted.` });
    await refresh().catch(fail);
  }

  const alert = note && <p className={note.bad ? "notice bad" : "notice"} role={note.bad ? "alert" : "status"}>{note.text}</p>;
  if (!projects) return <section className="card"><h1>Projects</h1>{alert ?? <p className="hint">Loading…</p>}</section>;

  const add = (status: Project["status"] = "live") => { setNote(undefined); setOpen({ form: "project", status }); };
  const forms = (
    <>
      {open?.form === "project" && <ProjectForm old={open.old} status={open.status} people={projects.map((p) => p.handled_by).filter(Boolean)} close={() => setOpen(undefined)}
        save={async (p) => { await save(p, open.old); setOpen(undefined); if (!open.old) { setStatus(p.status); setQuery(""); } setNote({ text: `${p.name} is saved.` }); }} />}
      {open?.form === "login" && <AccountForm old={open.old} project={open.project.name} list={vault.list} close={() => setOpen(undefined)}
        save={async (a) => { await vault.save(a, open.old); setOpen(undefined); setNote({ text: `${a.service} is saved.` }); }} />}
      {open?.form === "attach" && <Attach project={open.project} list={vault.list} close={() => setOpen(undefined)}
        save={async (accounts) => { await save({ ...open.project, accounts }, open.project); setOpen(undefined); setNote({ text: `Logins for ${open.project.name} are updated.` }); }} />}
    </>
  );
  if (!projects.length) return (
    <section className="hello teal">
      <div><h1>Your first project</h1><p>Keep the client, the money, the end date and the logins of every project together.</p>{alert}<button className="primary" onClick={() => add()}><Icon name="plus" />Add project</button><button onClick={() => add("done")}>Add a finished project</button></div>
      <Art name="projects" />{forms}
    </section>
  );

  const all = sum(projects), got = sum(projects.map((p) => ({ amount: received(p) }))), left = sum(projects.map((p) => ({ amount: pending(p) }))), next = unpaid(projects).slice(0, 4);
  const q = query.trim().toLowerCase();
  const list = projects.filter((p) => (q ? `${p.name} ${p.handled_by} ${p.client_name} ${p.client_phone}`.toLowerCase().includes(q) : !status || p.status === status));

  return (
    <div className="stack">
      <section className="hero teal">
        <div className="head"><h1>Projects</h1><button className="primary" onClick={() => add()}><Icon name="plus" />Add project</button></div>
        <div className="figure">
          <p>Total revenue</p>
          <p className="huge" style={{ "--n": rupees(all).length } as React.CSSProperties}>{rupees(all)}</p>
          <dl className="split"><div><dt>Received</dt><dd>{rupees(got)}</dd></div><div><dt>Still to receive</dt><dd>{rupees(left)}</dd></div></dl>
        </div>
        <div className="next">
          <h2>{next.length ? "Next payments" : "Every payment is in"}</h2>
          <ul>
            {next.map(({ project, payment, index }) => (
              <li key={project.id + index}>
                <span><b>{project.name}</b><small>{payment.due_on ? `${longDate(payment.due_on).replace(/ (\w{3})\w* /, " $1 ")}, ${daysAway(payment.due_on, today())}` : "No date"}</small></span>
                <b className="sum">{rupees(payment.amount)}</b>
              </li>
            ))}
          </ul>
        </div>
        <Art name="projects" />
      </section>
      {alert}
      <div className="tools">
        <div className="switch" role="group" aria-label="Status">
          {(["live", "paused", "done", ""] as const).map((s) => (
            <button key={s} aria-pressed={!q && status === s} onClick={() => { setStatus(s); setQuery(""); }}>{s ? STATUS[s] : "All"} {projects.filter((p) => !s || p.status === s).length}</button>
          ))}
        </div>
        <label><span className="sr">Search projects</span><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search project, client or person" /></label>
        {status === "done" && !q && <button className="dark" onClick={() => add("done")}>Add a finished project</button>}
      </div>
      <div className="projects">
        {list.map((p) => (
          <ProjectCard key={p.id} p={p} colour={COLOURS.filter((c) => c !== "teal")[projects.indexOf(p) % 4]} open={shown === p.id} busy={busy} vault={vault}
            toggle={() => setShown(shown === p.id ? undefined : p.id)} pay={(i) => pay(p, i)} receive={(amount, date) => receive(p, amount, date)} finish={() => finish(p)} remove={() => remove(p)} edit={() => { setNote(undefined); setOpen({ form: "project", old: p }); }}
            addLogin={(old) => { setNote(undefined); setOpen({ form: "login", project: p, old }); }} attach={() => setOpen({ form: "attach", project: p })}
            copy={async (text, what) => setNote(await copyText(text, what))} go={go} />
        ))}
      </div>
      {!list.length && <div className="empty"><Art name="empty" /><p>{q ? "No projects match this search." : `No ${status ? STATUS[status].toLowerCase() : ""} projects.`}</p></div>}
      {forms}
    </div>
  );
}

const state = (x: Payment) => (x.paid_on ? "paid" : x.due_on && x.due_on < today() ? "late" : "due");

function ProjectCard({ p, colour, open, busy, vault, toggle, pay, receive, finish, edit, remove, addLogin, attach, copy, go }: {
  p: Project; colour: string; open: boolean; busy: boolean; vault: Vault; toggle: () => void; pay: (index: number) => void; receive: (amount: number, date: string) => Promise<boolean>; finish: () => void; edit: () => void; remove: () => void;
  addLogin: (old?: Saved) => void; attach: () => void; copy: (text: string, what: string) => void; go: (tab: "accounts") => void;
}) {
  const phone = phoneDigits(p.client_phone), link = webLink(p.link), logins = loginsOf(p, vault.list);
  const late = p.status !== "done" && p.ends_on && p.ends_on < today();
  return (
    <article className={open ? "project open" : "project"}>
      <header className={colour}>
        <div><h2>{p.name}</h2>{p.client_name && <p>{p.client_name}</p>}{p.handled_by && <p className="by">Handled by {p.handled_by}</p>}</div>
        <span className="status">{STATUS[p.status]}</span>
      </header>
      {p.amount > 0 && (
        <div className="worth">
          <b>{rupees(p.amount)}</b>
          <span>{pending(p) > 0 ? <>{rupees(pending(p))} left</> : "Fully paid"}</span>
          <div className="parts" role="img" aria-label={`${rupees(received(p))} received of ${rupees(p.amount)}`}>
            {schedule(p).map((x, i) => <i key={i} className={state(x)} style={{ flexGrow: x.amount }} />)}
          </div>
        </div>
      )}
      {p.status === "done" ? p.finished_on && <p className="ends">Finished on <b>{longDate(p.finished_on)}</b></p>
        : p.ends_on && <p className={late ? "ends late" : "ends"}>Ends around <b>{longDate(p.ends_on)}</b>, {daysAway(p.ends_on, today())}</p>}
      <div className="actions">
        {phone && <a href={`tel:+${phone}`} aria-label={`Call ${p.client_name || "the client"}`}>Call</a>}
        {phone && <a href={`https://wa.me/${phone}`} target="_blank" rel="noreferrer">WhatsApp</a>}
        {link && <a href={link} target="_blank" rel="noreferrer">Open site</a>}
        <button className="dark" aria-expanded={open} aria-label={`${open ? "Close" : "Open"} ${p.name}`} onClick={toggle}>{open ? "Close" : "Payments and logins"}</button>
      </div>
      {open && (
        <div className="more">
          <section>
            <h2>Payments</h2>
            {!p.amount ? <p className="hint">No amount added yet. Press Edit project to add it.</p> : p.plan === "open" && <Receive left={pending(p)} busy={busy} receive={receive} />}
            <ul className="entries">
              {p.payments.map((x, i) => (
                <li key={i}>
                  <span className={`dot ${state(x)}`}>{x.paid_on ? "✓" : i + 1}</span>
                  <div><b>{rupees(x.amount)}</b><small>{x.paid_on ? `Paid on ${longDate(x.paid_on)}` : x.due_on ? `Due ${longDate(x.due_on)}, ${daysAway(x.due_on, today())}` : "No due date"}</small></div>
                  <div className="actions"><button disabled={busy} aria-label={p.plan === "open" ? `Remove the ${rupees(x.amount)} payment` : `Mark ${p.payments.length > 1 ? `instalment ${i + 1}` : "payment"} ${x.paid_on ? "not paid" : "paid"}`} onClick={() => pay(i)}>{p.plan === "open" ? "Remove" : x.paid_on ? "Undo" : "Mark paid"}</button></div>
                </li>
              ))}
            </ul>
            {p.client_phone && <p>Client number <b>{p.client_phone}</b></p>}
            {p.notes && <p className="written">{p.notes}</p>}
            <div className="actions"><button onClick={edit} aria-label={`Edit ${p.name}`}>Edit project</button>{p.status !== "done" && <button disabled={busy} onClick={finish}>Mark finished</button>}<button className="danger" onClick={remove} aria-label={`Delete ${p.name}`}>Delete</button></div>
          </section>
          <section className="vault">
            <h2>Logins</h2>
            {vault.locks === undefined ? <p className="hint">{vault.problem || "Loading…"}</p>
              : !vault.locks || vault.code ? <><p>{vault.code ? "Save your recovery code in Accounts first." : "Create your vault in Accounts first. Its password opens the logins here too."}</p><button className="primary" onClick={() => go("accounts")}>Go to Accounts</button></>
              : !vault.open ? <UnlockForm vault={vault} />
              : (
                <>
                  {logins.length ? <ul className="entries logins">{logins.map((a) => <Login key={a.id} a={a} hide="project" copy={copy} edit={() => addLogin(a)} />)}</ul> : <p className="hint">No logins yet. Add a new one, or attach one you already saved in Accounts.</p>}
                  <div className="actions"><button onClick={() => addLogin()}>Add new login</button>{vault.list.length > 0 && <button onClick={attach}>Attach saved login</button>}</div>
                </>
              )}
          </section>
        </div>
      )}
    </article>
  );
}

/** For clients who pay whenever they can: type what came in. */
function Receive({ left, busy, receive }: { left: number; busy: boolean; receive: (amount: number, date: string) => Promise<boolean> }) {
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [error, setError] = useState("");
  if (left <= 0) return <p className="notice">Fully paid.</p>;
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = parseAmount(amount);
    if (!n) return setError("Enter the amount, like 5000 or 5,000");
    if (n > left) return setError(`Only ${rupees(left)} is left. If the price went up, change the total under Edit project`);
    if (!date) return setError("Choose the date it was received");
    setError("");
    if (await receive(n, date)) setAmount("");
  }
  return (
    <form className="receive" noValidate onSubmit={submit}>
      <label>Amount received (₹)<input name="received" inputMode="decimal" value={amount} maxLength={14} placeholder={String(left)} autoComplete="off" onChange={(e) => { setAmount(e.target.value); setError(""); }} /></label>
      <label>Date<input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} /></label>
      <button className="primary" disabled={busy}>Add payment</button>
      {error && <p className="notice bad" role="alert">{error}</p>}
    </form>
  );
}

function Attach({ project, list, close, save }: { project: Project; list: Saved[]; close: () => void; save: (accounts: string[]) => Promise<void> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [picked, setPicked] = useState(project.accounts);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { dialog.current?.showModal(); }, []);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try { await save(picked.filter((id) => list.some((a) => a.id === id))); } catch (e) { setError(message(e)); setBusy(false); }
  }
  return (
    <dialog ref={dialog} className="card" aria-labelledby="attach-title" onCancel={(e) => { e.preventDefault(); if (!busy) close(); }}>
      <form onSubmit={submit}>
        <h1 id="attach-title">Logins for {project.name}</h1>
        <p>One login can be used in many projects.</p>
        <div className="ticks">
          {[...list].sort((a, b) => a.service.localeCompare(b.service)).map((a) => {
            const named = byName(project.name, a);
            return (
              <label className="tick" key={a.id}>
                <input type="checkbox" disabled={named} checked={named || picked.includes(a.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, a.id] : picked.filter((id) => id !== a.id))} />
                <span><b>{a.service}</b><small>{a.email}{named && " (already has this project's name in Accounts)"}</small></span>
              </label>
            );
          })}
        </div>
        {error && <p className="notice bad" role="alert">{error}</p>}
        <div className="chips"><button className="primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button><button type="button" disabled={busy} onClick={close}>Cancel</button></div>
      </form>
    </dialog>
  );
}
