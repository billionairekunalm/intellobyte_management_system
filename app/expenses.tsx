"use client";
import { useEffect, useState } from "react";
import { message, supabase } from "../lib/client.ts";
import { ledger, pairs } from "../lib/balance.ts";
import { bars, byCategory, CATEGORIES, filterExpenses, monthName, NO_FILTERS, periods, rupees, sharesOf, total, type Expense, type Filters, type Partner, type Transfer } from "../lib/expenses.ts";
import { longDate, today } from "../lib/letter.ts";
import { clientLabel, type Project } from "../lib/projects.ts";
import { deleteEntry, dropShared, loadExpenses, loadTransfers, receiptUrl, sharedReceipts } from "../lib/receipts.ts";
import Bars from "./bars";
import Between, { type Move } from "./between";
import { categoryColour, COLOURS, DateTile } from "./date-tile";
import ExpenseForm from "./expense-form";
import { Art, Icon } from "./icons";
import { loadProjects } from "./projects";

type Open = { project?: string; old?: Expense; oldMove?: Transfer; move?: Partial<Move>; shared?: { key: string; picture: Blob } };

const explain = (e: unknown) =>
  e && typeof e === "object" && "code" in e && e.code === "PGRST205"
    ? "The expense tracker is not switched on in Supabase yet. Run supabase/expenses.sql in the SQL Editor, then refresh this page."
    : e && typeof e === "object" && "code" in e && e.code === "42703"
      ? "Expenses need a small update in Supabase. Run supabase/expenses-3.sql in the SQL Editor, then refresh this page."
      : message(e);

/** Lets the stylesheet shrink a long amount so it stays on one line. */
const fit = (text: string) => ({ "--n": text.length }) as React.CSSProperties;

export default function Expenses({ adding }: { adding: boolean | string }) {
  const [partners, setPartners] = useState<Partner[]>();
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [between, setBetween] = useState(false); // the "Who owes whom" view
  const [waiting, setWaiting] = useState<{ key: string; picture: Blob }[]>([]);
  const [open, setOpen] = useState<Open>();
  const [f, setF] = useState<Filters>({ ...NO_FILTERS, period: today().slice(0, 7) });
  const [note, setNote] = useState<{ text: string; bad?: boolean }>();

  async function refresh() {
    const [people, list, moves, clients] = await Promise.all([supabase.from("partners").select("id, name, is_company").order("created_at"), loadExpenses(), loadTransfers(), loadProjects()]);
    if (people.error) throw people.error;
    setPartners(people.data);
    setExpenses(list);
    setTransfers(moves);
    setProjects(clients);
    return people.data as Partner[];
  }
  const fail = (e: unknown) => setNote({ text: explain(e), bad: true });

  useEffect(() => {
    Promise.all([refresh(), sharedReceipts()]).then(([people, shots]) => {
      setWaiting(shots);
      if (people.length && (shots.length || adding)) setOpen({ shared: shots[0], project: typeof adding === "string" ? adding : undefined });
    }).catch(fail);
  }, []);

  async function saved(text: string, moved: boolean) {
    if (moved !== between) { setBetween(moved); window.scrollTo(0, 0); } // show the new entry where it can be seen
    const key = open?.shared?.key;
    if (key) await dropShared(key);
    const left = waiting.filter((w) => w.key !== key);
    setWaiting(left);
    setOpen(key && left[0] ? { shared: left[0] } : undefined);
    setNote({ text });
    await refresh().catch(fail);
  }

  async function discard() {
    if (!confirm("Remove the shared screenshots without adding them?")) return;
    await Promise.all(waiting.map((w) => dropShared(w.key)));
    setWaiting([]);
  }

  async function savePartner(form: HTMLFormElement, id?: string) {
    const name = String(new FormData(form).get("name")).trim().replace(/\s+/g, " ");
    if (!name) return;
    const { error } = id ? await supabase.from("partners").update({ name }).eq("id", id) : await supabase.from("partners").insert({ name });
    if (error) return setNote({ text: error.code === "23505" ? `${name} is already in the list.` : message(error), bad: true });
    if (!id) form.reset();
    setNote({ text: `${name} is saved.` });
    await refresh().catch(fail);
  }

  async function chooseCompany(id: string) {
    const mark = async (id: string, is_company: boolean) => { const { error } = await supabase.from("partners").update({ is_company }).eq("id", id); if (error) throw error; };
    try {
      const now = partners?.find((p) => p.is_company);
      if (now) await mark(now.id, false); // the database allows only one
      if (id) await mark(id, true);
      setNote({ text: "The company’s account is saved." });
    } catch (error) { fail(error); }
    await refresh().catch(fail);
  }

  async function remove(table: "expenses" | "transfers", e: Expense | Transfer, what: string) {
    if (!confirm(`Delete ${what}? This cannot be undone.`)) return;
    try {
      await deleteEntry(table, e);
      await refresh();
      setNote({ text: `${what} is deleted.` });
    } catch (error) { fail(error); }
  }

  async function view(e: { receipt: string | null }) {
    const tab = window.open("", "_blank"); // opened before waiting, or phones block it as a pop-up
    try {
      const url = await receiptUrl(e.receipt!);
      if (tab) tab.location.href = url;
      else window.location.href = url;
    } catch (error) { tab?.close(); fail(error); }
  }

  const alert = note && <p className={note.bad ? "notice bad" : "notice"} role="status">{note.text}</p>;
  if (!partners) return <section className="card"><h1>Expenses</h1>{alert ?? <p className="hint">Loading…</p>}</section>;

  const name = (id: string | null) => partners.find((p) => p.id === id)?.name ?? "";
  const shown = filterExpenses(expenses, f);
  const company = (l: Expense[]) => l.filter((e) => !sharesOf(e).length), personal = (l: Expense[]) => l.filter((e) => sharesOf(e).length);
  const account = partners.find((p) => p.is_company)?.id;
  const balance = pairs(ledger(expenses, transfers, account));
  const owing = balance.filter((p) => p.sum > 0 && p.owes !== account && p.to !== account);
  const start = (o: Open) => { setNote(undefined); setOpen(o); };
  const list = (ids: string[]) => ids.map(name).join(", ").replace(/, ([^,]*)$/, " and $1");
  const client = (id: string | null) => projects.find((p) => p.id === id);
  const forWhom = (e: Expense) => (e.split.length ? `split between ${list(e.split.map((s) => s.id))}` : e.personal_for ? `personal for ${name(e.personal_for)}` : client(e.project_id) ? `for ${clientLabel(client(e.project_id)!)}` : "for the company");
  const { months, years } = periods(expenses, today());
  const set = (k: keyof Filters) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const categories = byCategory(shown);
  const extra = [f.paidBy, f.spentFor, f.category, f.project].filter(Boolean).length;

  const people = (
    <div className="people">
      {partners.map((p) => (
        <form key={p.id + p.name} onSubmit={(e) => { e.preventDefault(); savePartner(e.currentTarget, p.id); }}>
          <input name="name" aria-label={`Name of ${p.name}`} defaultValue={p.name} maxLength={60} required /><button>Rename</button>
        </form>
      ))}
      <form onSubmit={(e) => { e.preventDefault(); savePartner(e.currentTarget); }}>
        <input name="name" aria-label="New partner name" placeholder="Partner name" maxLength={60} required /><button>Add</button>
      </form>
      {partners.length > 1 && (
        <label>Which one is the company’s own account?
          <select value={partners.find((p) => p.is_company)?.id ?? ""} onChange={(e) => chooseCompany(e.target.value)}><option value="">None of them</option>{partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        </label>
      )}
    </div>
  );

  const form = open && <ExpenseForm key={open.shared?.key ?? open.old?.id ?? open.oldMove?.id ?? "new"} partners={partners} projects={projects} project={open.project} expenses={expenses} transfers={transfers} old={open.old} oldMove={open.oldMove} move={open.move} shared={open.shared?.picture} close={() => setOpen(undefined)} saved={saved} />;

  if (!partners.length) return (
    <section className="hello coral">
      <div><h1>Who pays for things?</h1><p>Add each partner first. You can also add “Company account”.</p>{alert}{people}</div>
      <Art name="money" />
    </section>
  );

  return (
    <div className="stack">
      <div className="switch" role="group" aria-label="Expenses">
        <button aria-pressed={!between} onClick={() => setBetween(false)}>Spending</button>
        <button aria-pressed={between} onClick={() => setBetween(true)}>Who owes whom</button>
      </div>
      {form}
      {between ? (
        <Between partners={partners} balance={balance} transfers={transfers} alert={alert} add={(move) => start({ move: move ?? {} })} edit={(t) => start({ oldMove: t })} view={view}
          remove={(t) => remove("transfers", t, `${rupees(t.amount)} from ${name(t.from_id)} to ${name(t.to_id)}`)} />
      ) : (<>
      <section className="hero coral">
        <div className="head">
          <h1>Expenses</h1>
          <button className="primary" onClick={() => start({})}><Icon name="plus" />Add expense</button>
        </div>
        <div className="figure">
          <label className="period"><span className="sr">Period</span>
            <select value={f.period} onChange={set("period")}>
              <option value="">All time</option>
              <optgroup label="Month">{months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}</optgroup>
              <optgroup label="Year">{years.map((y) => <option key={y}>{y}</option>)}</optgroup>
              <option value="custom">Choose dates</option>
            </select>
          </label>
          <p className="huge" style={fit(rupees(total(shown)))}>{rupees(total(shown))}</p>
          <p>Company <b>{rupees(total(company(shown)))}</b><br />Personal <b>{rupees(total(personal(shown)))}</b></p>
          {partners.some((p) => p.id === f.spentFor) && <p>{name(f.spentFor)}’s own part <b>{rupees(total(shown.flatMap(sharesOf).filter((s) => s.id === f.spentFor)))}</b></p>}
        </div>
        <Bars data={bars(shown, f.period, today())} />
        <Art name="money" />
      </section>
      {f.period === "custom" && <div className="two dates"><label>From<input type="date" value={f.from} onChange={set("from")} /></label><label>To<input type="date" value={f.to} min={f.from} onChange={set("to")} /></label></div>}
      {alert}
      {owing.length > 0 && <button className="owing" onClick={() => { setBetween(true); window.scrollTo(0, 0); }}><span>{owing.slice(0, 2).map((p) => <span key={p.owes + p.to}><b>{name(p.owes)}</b> owes <b>{name(p.to)}</b> <b className="keep">{rupees(p.sum)}</b></span>)}{owing.length > 2 && <span>and {owing.length - 2} more</span>}</span><Icon name="arrow" /></button>}
      {waiting.length > 0 && !open && (
        <p className="notice warn">
          {waiting.length} shared screenshot{waiting.length === 1 ? " is" : "s are"} waiting.{" "}
          <button className="link" onClick={() => setOpen({ shared: waiting[0] })}>Add now</button>{" "}
          <button className="link" onClick={discard}>Remove</button>
        </p>
      )}
      <ul className="payers" aria-label="Who paid">
        {partners.map((p, i) => {
          const paid = shown.filter((e) => e.paid_by === p.id), all = total(shown);
          return (
            <li key={p.id} className={COLOURS.filter((c) => c !== "coral")[i % 4]}>
              <span>{p.name} paid{all > 0 && <em>{Math.round((total(paid) / all) * 100)}%</em>}</span>
              <b className="fit" style={fit(rupees(total(paid)))}>{rupees(total(paid))}</b>
              <small>Company {rupees(total(company(paid)))}<br />Personal {rupees(total(personal(paid)))}</small>
            </li>
          );
        })}
      </ul>
      <div className="split">
        <section className="card">
          <div className="find">
            <label><span className="sr">Search expenses</span><input type="search" value={f.query} onChange={set("query")} placeholder="Search reason or amount" /></label>
            <details open={extra > 0 || undefined}>
              <summary>Filters{extra > 0 && ` (${extra} on)`}</summary>
              <div className="filters">
                <label>Paid by
                  <select value={f.paidBy} onChange={set("paidBy")}><option value="">Everyone</option>{partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                </label>
                <label>For
                  <select value={f.spentFor} onChange={set("spentFor")}>
                    <option value="">Company and personal</option><option value="company">Company</option><option value="personal">All personal</option>
                    {partners.map((p) => <option key={p.id} value={p.id}>{p.name}, personal</option>)}
                  </select>
                </label>
                <label>Category
                  <select value={f.category} onChange={set("category")}><option value="">All categories</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
                </label>
                {projects.length > 0 && (
                  <label>Client project
                    <select value={f.project} onChange={set("project")}><option value="">With and without a client</option><option value="any">All clients</option>{projects.map((p) => <option key={p.id} value={p.id}>{clientLabel(p)}</option>)}</select>
                  </label>
                )}
              </div>
            </details>
          </div>
          <ul className="entries" aria-label="Expenses">
            {shown.map((e) => (
              <li key={e.id}>
                <DateTile date={e.spent_on} category={e.category} />
                <div><b>{e.reason}</b><small>{e.category}</small><small>{name(e.paid_by)} paid, {forWhom(e)}</small></div>
                <b className="sum">{rupees(e.amount)}</b>
                <div className="actions">
                  {e.receipt && <button onClick={() => view(e)}>Screenshot</button>}
                  <button onClick={() => start({ old: e })} aria-label={`Edit ${e.reason}`}>Edit</button>
                  <button className="danger" onClick={() => remove("expenses", e, `${rupees(e.amount)} for ${e.reason}`)} aria-label={`Delete ${e.reason}`}>Delete</button>
                </div>
              </li>
            ))}
          </ul>
          {!shown.length && <div className="empty"><Art name="empty" /><p>{expenses.length ? "No expenses match this period and these filters." : "No expenses yet. Press Add expense to save the first one."}</p></div>}
        </section>
        <aside className="stack">
          {categories.length > 0 && (
            <section className="card">
              <h2>Where it went</h2>
              <ul className="spines">
                {categories.map(({ category, sum }) => (
                  <li key={category} className={categoryColour(category)} style={{ "--w": sum / categories[0].sum } as React.CSSProperties}><span>{category}</span><b>{rupees(sum)}</b></li>
                ))}
              </ul>
            </section>
          )}
          <section className="card"><details open={partners.length < 2}><summary>Partners</summary>{people}</details></section>
        </aside>
      </div>
      </>)}
    </div>
  );
}
