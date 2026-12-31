"use client";
import { useEffect, useMemo, useState } from "react";
import { saveBill, saveService } from "../lib/bill-store.ts";
import { billProblem, calc, KIND, mergeServices, newItem, planAmounts, PLANS, planSum, sameState, STATES, UNITS, type Bill, type BillData, type Company, type Item, type Service } from "../lib/bills.ts";
import { billPages } from "../lib/bill-pdf.ts";
import { message } from "../lib/client.ts";
import { parseAmount, rupees } from "../lib/expenses.ts";
import { shiftDays, today, type Fonts } from "../lib/letter.ts";
import type { Project } from "../lib/projects.ts";
import BillPages from "./bill-page";
import ClientFields from "./client-fields";
import { COLOURS } from "./date-tile";
import { Icon } from "./icons";
import { DatePick, Pick } from "./pickers";

/** What a new or edited quotation or invoice starts with. */
export type Draft = { kind: "quote" | "invoice"; data: BillData; project_id: string | null; parent_id: string | null; old?: Bill };
type Row = Omit<Item, "qty" | "price"> & { qty: string; price: string; key: number };
let keys = 0;
const row = (i: Item, blank = false): Row => ({ ...i, qty: String(i.qty), price: blank || !i.price ? "" : String(i.price), key: ++keys });
const number = (s: string) => (/^\d+(\.\d+)?$/.test(s.replaceAll(",", "").trim()) ? Number(s.replaceAll(",", "")) : NaN);
const DAYS = [7, 15, 30];

export default function BillForm({ draft, company, services, projects, bills, fonts, close, saved, refresh }: {
  draft: Draft; company: Company; services: Service[]; projects: Project[]; bills: Bill[]; fonts?: Fonts; close: () => void; saved: (b: Bill) => void; refresh: () => Promise<void>;
}) {
  const { kind, old } = draft, quote = kind === "quote", what = KIND[kind].toLowerCase();
  const [d, setD] = useState<BillData>(() => ({ ...draft.data, company }));
  const [project, setProject] = useState(draft.project_id ?? "");
  const [rows, setRows] = useState<Row[]>(() => draft.data.items.map((i) => row(i)));
  const [discount, setDiscount] = useState(draft.data.discount.value ? String(draft.data.discount.value) : "");
  const [rate, setRate] = useState(String(draft.data.gst.rate));
  const [date, setDate] = useState(old?.issued_on ?? today());
  const [changed, setChanged] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [look, setLook] = useState(false); // on a phone, the page is shown instead of the form
  const all = useMemo(() => mergeServices(services), [services]);
  useEffect(() => { window.scrollTo(0, 0); }, [look]);

  const set = (change: Partial<BillData>) => { setD((now) => ({ ...now, ...change })); setChanged(true); setError(""); };
  const text = (k: "title" | "intro" | "timeline" | "excluded" | "terms") => ({ value: d[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set({ [k]: e.target.value }) });
  const edit = (key: number, change: Partial<Row>) => { setRows((now) => now.map((r) => (r.key === key ? { ...r, ...change } : r))); setChanged(true); setError(""); setNote(""); };
  const add = (r: Row) => { setRows((now) => [...now, r]); setChanged(true); setError(""); setNote(""); };

  const items = rows.map(({ key, ...r }): Item => ({ ...r, qty: number(r.qty), price: r.price.trim() ? parseAmount(r.price) ?? (number(r.price) === 0 ? 0 : NaN) : NaN }));
  const off = discount.trim() ? number(discount) : 0;
  const data: BillData = { ...d, items, discount: { ...d.discount, value: off }, gst: { ...d.gst, rate: number(rate) } };
  // The preview treats what is not typed yet as zero.
  const shown: BillData = { ...data, client: { ...d.client, name: d.client.name.trim() || "Client name" }, items: items.map((i) => ({ ...i, name: i.name.trim() || "Service", qty: i.qty || 0, price: i.price || 0 })), discount: { ...d.discount, value: off || 0 },
    gst: { ...data.gst, rate: data.gst.rate || 0 }, parts: d.parts.map((p) => ({ ...p, percent: p.percent || 0 })) };
  const c = calc(shown), taxed = d.gst.mode !== "none";
  const each = planAmounts(c.total, shown.parts);
  const view = useMemo(() => {
    if (!fonts) return { pages: [], error: "" };
    try { return { pages: billPages({ id: "", rev: 1, kind, number: old?.number ?? "New", issued_on: date || today(), status: "open", project_id: null, parent_id: null, total: c.total, data: shown }, fonts), error: "" }; }
    catch (e) { return { pages: [], error: message(e) }; }
  }, [fonts, d, rows, discount, rate, date]);

  async function submit() {
    const missing = rows.find((r) => !r.price.trim());
    const wrong = !date ? "Choose the date" : missing && missing.name.trim() ? `Enter the price of ${missing.name}` : Number.isNaN(off) ? "The discount should be a number" : billProblem(kind, data) ?? view.error;
    if (wrong) return setError(wrong);
    setBusy(true);
    try {
      const clean = (s: string) => s.trim();
      const client = Object.fromEntries(Object.entries(d.client).map(([k, v]) => [k, clean(v)])) as BillData["client"];
      saved(await saveBill({ kind, issued_on: date, status: old?.status ?? "open", project_id: project || null, parent_id: draft.parent_id, total: c.total,
        data: { ...data, client, title: clean(d.title), items: items.map((i) => ({ ...i, name: clean(i.name), details: clean(i.details), sac: clean(i.sac) })) } }, old));
    } catch (e) { setError(message(e)); setBusy(false); }
  }

  async function remember(i: Item) {
    try { await saveService({ name: i.name, details: i.details, unit: i.unit || "project", price: i.price, sac: i.sac }, services); await refresh(); setNote(`${i.name.trim()} is saved with the price ${rupees(i.price)}.`); }
    catch (e) { setError(message(e)); }
  }
  const known = (i: Item) => services.some((s) => s.name.toLowerCase() === i.name.trim().toLowerCase() && s.price === i.price && s.details === i.details.trim() && s.unit === i.unit);

  let step = 0;
  const part = (title: string, children: React.ReactNode, ok = false, n = ++step) => (
    <fieldset className="card part-card"><legend><i className={ok ? "ok" : ""} aria-hidden="true">{ok ? "✓" : n}</i>{title}</legend>{children}</fieldset>
  );
  const buttons = (
    <div className="chips">
      <button type="button" className="primary" disabled={busy || !fonts} onClick={submit}>{busy ? "Saving…" : `Save ${what}`}</button>
      <button type="button" disabled={busy} onClick={() => { if (!changed || confirm(`Close without saving this ${what}?`)) close(); }}>Cancel</button>
    </div>
  );

  return (
    <div className={look ? "desk bill-desk look" : "desk bill-desk"}>
      <form className="steps" noValidate autoComplete="off" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div className="make sky">
          <div><h1>{old ? `Edit ${old.number}` : `New ${what}`}</h1><p>Total <b className="money">{rupees(c.total)}</b>{taxed && " with GST"}</p></div>
          <button type="button" className="see" onClick={() => setLook(true)}>See the {what}</button>
        </div>
        {part("Client", <ClientFields client={d.client} project={project} projects={projects} bills={bills} change={(client, p) => { set({ client, ...(!d.title.trim() && p !== project ? { title: projects.find((x) => x.id === p)?.name ?? "" } : {}) }); setProject(p); }} />, !!d.client.name.trim())}
        {part("Services and prices", (
          <>
            {rows.map((r, n) => {
              const i = items[n];
              return (
                <div className="line-item" key={r.key} role="group" aria-label={`Service ${n + 1}`}>
                  <div className="head"><b>{n + 1}. {r.name.trim() || "Own service"}</b><button type="button" onClick={() => { setRows(rows.filter((x) => x.key !== r.key)); setChanged(true); setError(""); }} aria-label={`Remove ${r.name || `service ${n + 1}`}`}>Remove</button></div>
                  <label>Name<input name="service" value={r.name} maxLength={120} onChange={(e) => edit(r.key, { name: e.target.value })} /></label>
                  <label>What is included (one point on each line)<textarea className="plain" rows={Math.min(8, Math.max(2, r.details.split("\n").length))} value={r.details} maxLength={1500} onChange={(e) => edit(r.key, { details: e.target.value })} /></label>
                  <div className="sums">
                    <label>Quantity<input name="qty" inputMode="decimal" value={r.qty} maxLength={9} onChange={(e) => edit(r.key, { qty: e.target.value })} /></label>
                    <Pick label="Unit" value={r.unit} onChange={(unit) => edit(r.key, { unit })} options={[...new Set([...UNITS, r.unit].filter(Boolean))].map((u) => ({ value: u, label: u })).concat({ value: "", label: "No unit" })} />
                    <label>Price (₹)<input name="price" inputMode="decimal" value={r.price} maxLength={14} placeholder="0" onChange={(e) => edit(r.key, { price: e.target.value })} /></label>
                    {taxed && <label>SAC or HSN code<input inputMode="numeric" value={r.sac} maxLength={8} onChange={(e) => edit(r.key, { sac: e.target.value.replace(/\D/g, "") })} /></label>}
                  </div>
                  <div className="head"><span>{i.name.trim() && i.price > 0 && !known(i) && <button type="button" className="link" onClick={() => remember(i)}>Save this service and price for next time</button>}</span><b className="sum">{rupees(shown.items[n].qty * shown.items[n].price)}</b></div>
                </div>
              );
            })}
            {note && <p className="notice" role="status">{note}</p>}
            <Pick label={rows.length ? "Add another service" : "Choose a service"} value="" onChange={(name) => { const s = all.find((x) => x.name === name)!; add(row(newItem(s), s.price === null)); }} none="Nothing matches. Close this and press Own service."
              options={all.map((s, i) => ({ value: s.name, label: s.name, sub: s.price === null ? undefined : `${rupees(s.price)} per ${s.unit}`, group: s.group, colour: COLOURS[i % COLOURS.length] }))} />
            <div className="chips"><button type="button" onClick={() => add(row(newItem(), true))}><Icon name="plus" />Own service</button></div>
          </>
        ), rows.length > 0 && items.every((i) => i.name.trim() && i.qty > 0 && i.price >= 0))}
        {part("GST and discount", (
          <>
            <div className="lengths three" role="group" aria-label="GST">
              {([["none", "No GST"], ["add", "Add GST"], ["inside", "Price has GST"]] as const).map(([mode, label]) => <button type="button" key={mode} aria-pressed={d.gst.mode === mode} onClick={() => set({ gst: { ...d.gst, mode } })}>{label}</button>)}
            </div>
            {taxed && (
              <>
                <p className="hint">{d.gst.mode === "add" ? "GST is added on top of your prices." : "Your prices already contain GST. It is shown separately."}</p>
                <div className="two">
                  <label>GST rate (%)<input name="rate" inputMode="decimal" value={rate} maxLength={5} onChange={(e) => { setRate(e.target.value); setChanged(true); setError(""); }} /></label>
                  <p className="lasts">{!d.client.state ? "Choose the client’s state above" : <>{sameState(d) ? "CGST and SGST" : "IGST"}<b>{STATES[d.client.state]} client</b></>}</p>
                </div>
                {!d.company.gstin && <p className="notice warn">{quote ? "Your GST number is not in Company details yet. You need it to charge GST." : "Add your GST number in Company details before you charge GST."}</p>}
              </>
            )}
            {!taxed && !quote && d.company.gstin && <p className="notice warn">Your company has a GST number, so invoices in India normally need GST. Ask your CA if you are not sure.</p>}
            <div className="two">
              <label>Discount (optional)<input name="discount" inputMode="decimal" value={discount} maxLength={12} placeholder="0" onChange={(e) => { setDiscount(e.target.value); setChanged(true); setError(""); }} /></label>
              <div className="switch wide" role="group" aria-label="Discount in">
                <button type="button" aria-pressed={d.discount.kind === "amount"} onClick={() => set({ discount: { ...d.discount, kind: "amount" } })}>₹</button>
                <button type="button" aria-pressed={d.discount.kind === "percent"} onClick={() => set({ discount: { ...d.discount, kind: "percent" } })}>%</button>
              </div>
            </div>
            <dl className="adds">
              {(c.discount > 0 || taxed || c.roundOff !== 0) && <div><dt>Subtotal</dt><dd>{rupees(c.subtotal)}</dd></div>}
              {c.discount > 0 && <div><dt>Discount</dt><dd>{rupees(-c.discount)}</dd></div>}
              {taxed && <div><dt>{d.gst.mode === "inside" ? "GST inside the price" : `GST ${rate}%`}</dt><dd>{rupees(c.tax)}</dd></div>}
              {c.roundOff !== 0 && <div><dt>Round off</dt><dd>{rupees(c.roundOff)}</dd></div>}
              <div className="end"><dt>Total</dt><dd>{rupees(c.total)}</dd></div>
            </dl>
          </>
        ))}
        {quote && part("Payment plan", (
          <>
            <div className="chips" role="group" aria-label="Payment plan">
              {PLANS.map((p) => <button type="button" key={p.name} aria-pressed={JSON.stringify(p.parts) === JSON.stringify(d.parts)} onClick={() => set({ parts: p.parts })}>{p.name}</button>)}
              <button type="button" onClick={() => set({ parts: [...d.parts, { label: "", percent: Math.max(0, 100 - planSum(shown.parts)) }] })}><Icon name="plus" />Add part</button>
            </div>
            {d.parts.map((p, i) => {
              const change = (x: Partial<typeof p>) => set({ parts: d.parts.map((q, n) => (n === i ? { ...q, ...x } : q)) });
              return (
                <div className="plan-part" key={i}>
                  <label>Part {i + 1}<input value={p.label} maxLength={60} placeholder="After testing" onChange={(e) => change({ label: e.target.value })} /></label>
                  <label>%<input inputMode="numeric" value={Number.isNaN(p.percent) ? "" : p.percent} maxLength={3} onChange={(e) => change({ percent: parseInt(e.target.value) })} /></label>
                  <b>{rupees(each[i])}</b>
                  <button type="button" className="round" onClick={() => set({ parts: d.parts.filter((_, n) => n !== i) })} aria-label={`Remove part ${i + 1}`}><Icon name="close" /></button>
                </div>
              );
            })}
            {d.parts.length > 0 && planSum(shown.parts) !== 100 && <p className="notice warn" role="status">The parts add up to {planSum(shown.parts)}%. They must add up to 100%.</p>}
          </>
        ))}
        {part("Dates and wording", (
          <>
            <div className="two pair">
              <DatePick label={`${KIND[kind]} date`} value={date} onChange={(v) => { setDate(v); setChanged(true); setError(""); }} />
              <DatePick label={quote ? "Valid until" : "Pay by"} value={d.until} min={date} ahead clear onChange={(until) => set({ until })} />
            </div>
            <div className="chips">{DAYS.map((n) => <button type="button" key={n} aria-pressed={!!date && d.until === shiftDays(date, n)} disabled={!date} onClick={() => set({ until: shiftDays(date, n) })}>{n} days</button>)}</div>
            <label>Heading (optional)<input name="title" maxLength={120} placeholder="Clinic website and booking app" {...text("title")} /></label>
            <label>{quote ? "Short message to the client (optional)" : "Note to the client (optional)"}<textarea className="plain" rows={2} maxLength={1200} {...text("intro")} /></label>
            {quote && (
              <>
                <label>Timeline, one step on each line (optional)<textarea className="plain" rows={3} maxLength={1200} placeholder={"Design ready in 2 weeks\nWebsite live in 5 weeks"} {...text("timeline")} /></label>
                <label>Not included, one on each line (optional)<textarea className="plain" rows={2} maxLength={1200} placeholder="Photography and content writing" {...text("excluded")} /></label>
              </>
            )}
            <label>Terms, one on each line<textarea className="plain" rows={quote ? 6 : 2} maxLength={3000} {...text("terms")} /></label>
          </>
        ))}
        {view.error && view.error !== error && <p className="notice bad" role="alert">{view.error}</p>}
        {error && <p className="notice bad" role="alert">{error}</p>}
        {buttons}
      </form>
      <section aria-label="Preview" className="preview sky">
        <button type="button" className="back" onClick={() => setLook(false)}>Back to the form</button>
        <BillPages pages={view.pages} label={`${KIND[kind]} preview`} />
      </section>
    </div>
  );
}
