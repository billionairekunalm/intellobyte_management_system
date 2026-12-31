"use client";
import { useEffect, useRef, useState } from "react";
import { deleteBill, getBillKit, loadBills, loadCompany, loadServices, saveBill } from "../lib/bill-store.ts";
import { KIND, leftOf, NO_CLIENT, NO_COMPANY, standing, type Bill, type Company, type Item, type Kind, type Service } from "../lib/bills.ts";
import { message } from "../lib/client.ts";
import { rupees } from "../lib/expenses.ts";
import { longDate, shiftDays, today, type Fonts } from "../lib/letter.ts";
import { sum, type Project } from "../lib/projects.ts";
import { loadRenewals } from "../lib/renewal-store.ts";
import { renewalItem, type Renewal } from "../lib/renewals.ts";
import BillForm, { type Draft } from "./bill-form";
import { CompanyForm, ServiceList } from "./bill-settings";
import BillSheet from "./bill-sheet";
import { clientOf } from "./client-fields";
import { DateTile } from "./date-tile";
import { Art, Icon } from "./icons";
import { loadProjects } from "./projects";
import ReceiptForm from "./receipt-form";
import type { Note } from "./vault";

/** Asked for from another page: "quote", "invoice" or "receipt", with ":" and a project's id when it is for one. "renewal:" and its id makes the invoice for a renewal. */
export type Ask = { what: string };

export default function Bills({ active, ask }: { active: boolean; ask?: Ask }) {
  const [bills, setBills] = useState<Bill[]>();
  const [projects, setProjects] = useState<Project[]>([]);
  const [own, setOwn] = useState<Service[]>([]);
  const [company, setCompany] = useState<Company>(); // undefined until it is filled in once
  const [fonts, setFonts] = useState<Fonts>();
  const [kind, setKind] = useState<Kind>("quote");
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<Draft>();
  const [paying, setPaying] = useState<{ invoice?: Bill; start?: Project }>();
  const [open, setOpen] = useState<{ id: string; fresh?: boolean }>();
  const [settings, setSettings] = useState<"company" | "services">();
  const [note, setNote] = useState<Note>();
  const fail = (e: unknown) => setNote({ text: message(e), bad: true });
  const refresh = async () => { const [b, p, s, c] = await Promise.all([loadBills(), loadProjects(), loadServices(), loadCompany()]); setBills(b); setProjects(p); setOwn(s); setCompany(c); return { bills: b, projects: p, company: c }; };

  const done = useRef<Ask>(undefined);
  useEffect(() => {
    if (!active) return;
    getBillKit().then((k) => setFonts(k.fonts), fail);
    refresh().then(async (now) => {
      if (!ask || done.current === ask) return;
      done.current = ask;
      const [what, id] = ask.what.split(":") as [Kind | "renewal", string?];
      if (what === "renewal") {
        const r = (await loadRenewals()).find((x) => x.id === id);
        if (r) start("invoice", now.projects.find((p) => p.id === r.project_id), now, r);
        return;
      }
      start(what, now.projects.find((p) => p.id === id), now);
    }).catch(fail);
  }, [active, ask]);

  function start(what: Kind, p?: Project, now = { bills: bills!, company }, r?: Renewal) {
    if (draft && !confirm("You have a bill open that is not saved. Leave it and start a new one?")) return;
    setNote(undefined); setKind(what); setQuery("");
    if (what === "receipt") { setDraft(undefined); return setPaying({ start: p }); }
    const c = now.company ?? NO_COMPANY, last = now.bills.find((b) => b.kind !== "receipt");
    setDraft({ kind: what, project_id: p?.id ?? null, parent_id: null, data: {
      company: c, client: p ? clientOf(p, now.bills) : r ? clientOf({ id: "", name: "", client_name: r.client_name, client_phone: r.client_phone }, now.bills) : NO_CLIENT,
      title: r ? "" : p?.name ?? "", items: r ? [renewalItem(r)] : [], renewal: r && { id: r.id, due_on: r.due_on }, discount: { kind: "amount", value: 0 },
      gst: { mode: last?.data.gst.mode ?? (c.gstin ? "add" : "none"), rate: last?.data.gst.rate ?? 18 }, // same as last time
      until: shiftDays(today(), what === "quote" ? 15 : 7), intro: "", timeline: "", excluded: "", terms: what === "quote" ? c.quote_terms : c.invoice_terms, parts: [],
    } });
  }
  const again = (b: Bill, change: Partial<Draft> = {}, data: Partial<Bill["data"]> = {}) => {
    const k = (change.kind ?? b.kind) as Draft["kind"];
    setOpen(undefined); setNote(undefined); setKind(k);
    setDraft({ kind: k, project_id: b.project_id, parent_id: null, ...change, data: { ...b.data, against: undefined, part: undefined, renewal: undefined, until: shiftDays(today(), k === "quote" ? 15 : 7), ...data } });
  };
  const invoiceFrom = (b: Bill, items?: Item[], part?: number) => again(b, { kind: "invoice", parent_id: b.id }, {
    ...(items ? { items, discount: { kind: "amount" as const, value: 0 } } : {}), part, against: b.number, parts: [], intro: "", timeline: "", excluded: "", terms: (company ?? NO_COMPANY).invoice_terms });

  async function status(b: Bill, s: Bill["status"]) {
    const inProject = b.kind === "receipt" && projects.find((p) => p.id === b.project_id);
    if (s === "cancelled" && !confirm(`Cancel ${b.number}? Its number stays in your records.${inProject ? ` If you added this payment to ${inProject.name}, undo it in Projects too.` : ""}`)) return;
    const { kind, issued_on, project_id, parent_id, total, data } = b;
    try { await saveBill({ kind, issued_on, project_id, parent_id, total, data, status: s }, b); await refresh(); } catch (e) { setOpen(undefined); fail(e); }
  }
  async function remove(b: Bill) {
    if (!confirm(`Delete ${b.number} for ${b.data.client.name}? This cannot be undone.${b.kind === "receipt" && b.project_id ? " If you added this payment to the project, undo it in Projects too." : ""}`)) return;
    setOpen(undefined);
    try { await deleteBill(b); setNote({ text: `${b.number} is deleted.` }); await refresh(); } catch (e) { fail(e); }
  }
  async function finish(b: Bill, warning?: string) {
    setDraft(undefined); setPaying(undefined); setKind(b.kind); setQuery("");
    setNote(warning ? { text: warning, bad: true } : undefined);
    setBills((now) => [b, ...(now ?? []).filter((x) => x.id !== b.id)]);
    setOpen({ id: b.id, fresh: true });
    await refresh().catch(fail);
  }

  const alert = note && <p className={note.bad ? "notice bad" : "notice"} role={note.bad ? "alert" : "status"}>{note.text}</p>;
  if (!bills) return <section className="card"><h1>Bills</h1>{alert ?? <p className="hint">Loading…</p>}{note?.bad && <button className="link" onClick={() => { setNote(undefined); refresh().catch(fail); }}>Try again</button>}</section>;
  const me = company ?? NO_COMPANY, day = today();
  const services = async () => setOwn(await loadServices());
  if (draft) return <BillForm draft={draft} company={me} services={own} projects={projects} bills={bills} fonts={fonts} close={() => setDraft(undefined)} saved={finish} refresh={services} />;

  const owed = bills.map((b) => ({ b, amount: leftOf(b, bills) })).filter((x) => x.amount), late = owed.filter((x) => x.b.data.until && x.b.data.until < day);
  const waiting = bills.filter((b) => b.kind === "quote" && standing(b, bills, day).text === "Waiting");
  const q = query.trim().toLowerCase();
  const list = bills.filter((b) => b.kind === kind && `${b.number} ${b.data.client.name} ${b.data.client.person} ${b.data.title} ${b.total}`.toLowerCase().includes(q));
  const months = [...new Set(list.map((b) => b.issued_on.slice(0, 7)))].sort().reverse();
  const shown = open && bills.find((b) => b.id === open.id);
  const words: Record<Kind, string> = { quote: "No quotations yet. Send a client your price in a few taps.", invoice: "No invoices yet. Make one here, or from a quotation the client accepted.", receipt: "No receipts yet. Record a payment on an invoice, or make one for an advance." };

  return (
    <div className="stack">
      <section className="hero sky">
        <div className="head"><h1>Bills</h1></div>
        <div className="figure">
          <p>To receive on invoices</p>
          <p className="huge" style={{ "--n": rupees(sum(owed)).length } as React.CSSProperties}>{rupees(sum(owed))}</p>
          <p>{late.length ? <><b>{rupees(sum(late))}</b> is late</> : owed.length ? "Nothing is late" : "Every invoice is paid"}{waiting.length > 0 && <>, {waiting.length} quotation{waiting.length === 1 ? "" : "s"} waiting for an answer</>}</p>
        </div>
        <div className="flow new-bill">
          <h2>Make a new one</h2>
          <div>{(["quote", "invoice", "receipt"] as const).map((k) => <button key={k} onClick={() => start(k)}><Icon name="plus" />{KIND[k]}</button>)}</div>
          <div className="chips"><button onClick={() => { setNote(undefined); setSettings("services"); }}>Services and prices</button><button onClick={() => { setNote(undefined); setSettings("company"); }}>Company details</button></div>
        </div>
        <Art name="money" />
      </section>
      {alert}
      {!company && <p className="notice warn">Fill in your company details once, so your address, GST number and bank details are printed. <button className="link" onClick={() => setSettings("company")}>Add company details</button></p>}
      <div className="tools">
        <div className="switch" role="group" aria-label="Kind">{(["quote", "invoice", "receipt"] as const).map((k) => <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{KIND[k]}s {bills.filter((b) => b.kind === k).length}</button>)}</div>
        {bills.length > 0 && <label><span className="sr">Search bills</span><input type="search" value={query} placeholder="Search client, number or amount" onChange={(e) => setQuery(e.target.value)} /></label>}
      </div>
      {months.map((m) => (
        <section className="card" key={m}>
          <h2>{longDate(`${m}-01`).slice(2)}</h2>
          <ul className="entries sent bill-list" aria-label={`${KIND[kind]}s`}>
            {list.filter((b) => b.issued_on.startsWith(m)).map((b) => {
              const at = standing(b, bills, day), left = leftOf(b, bills);
              return (
                <li key={b.id}>
                  <DateTile date={b.issued_on} colour="sky" />
                  <div><button className="cover" onClick={() => setOpen({ id: b.id })} aria-label={`Open ${b.number}, ${b.data.client.name}`}>{b.data.client.name}</button>{(b.data.title || b.data.items[0]) && <small>{b.data.title || b.data.items[0].name}</small>}<small>{b.number}</small></div>
                  <div className="worth"><b className="sum">{rupees(b.total)}</b><span className={`stand ${at.tone}`}>{at.text}</span>{left > 0 && left < b.total && <small>{rupees(left)} left</small>}</div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {!list.length && <div className="empty"><Art name="empty" /><p>{q ? `Nothing matches “${query}”.` : words[kind]}</p></div>}
      {shown && <BillSheet key={shown.id} bill={shown} bills={bills} fresh={open.fresh} close={() => setOpen(undefined)} show={(b) => setOpen({ id: b.id })} status={(s) => status(shown, s)} remove={() => remove(shown)}
        edit={() => again(shown, { old: shown, parent_id: shown.parent_id }, { until: shown.data.until, against: shown.data.against, part: shown.data.part, renewal: shown.data.renewal })} copy={() => again(shown)}
        invoice={(items, part) => invoiceFrom(shown, items, part)} pay={() => { setOpen(undefined); setPaying({ invoice: shown }); }} />}
      {paying && <ReceiptForm invoice={paying.invoice} start={paying.start} company={me} projects={projects} bills={bills} close={() => setPaying(undefined)} saved={finish} />}
      {settings === "company" && <CompanyForm old={me} close={() => setSettings(undefined)} saved={(c) => { setCompany(c); setSettings(undefined); setNote({ text: "Your company details are saved." }); }} />}
      {settings === "services" && <ServiceList own={own} close={() => setSettings(undefined)} refresh={services} />}
    </div>
  );
}
