"use client";
import { useEffect, useRef, useState } from "react";
import { deleteService, saveCompany, saveService } from "../lib/bill-store.ts";
import { mergeServices, UNITS, validGstin, type Company, type Service } from "../lib/bills.ts";
import { message } from "../lib/client.ts";
import { parseAmount, rupees } from "../lib/expenses.ts";
import { stateOptions } from "./client-fields";
import { Icon } from "./icons";
import { Pick } from "./pickers";

export function CompanyForm({ old, close, saved }: { old: Company; close: () => void; saved: (c: Company) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [f, setF] = useState(old);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const leave = () => { if (!busy && (f === old || confirm("Close without saving your changes?"))) close(); };
  const set = (change: Partial<Company>) => { setF({ ...f, ...change }); setError(""); };
  const field = (k: Exclude<keyof Company, "stamp">, label: string, max = 100, upper = false) =>
    <label>{label}<input name={k} value={f[k]} maxLength={max} autoComplete="off" autoCapitalize={upper ? "characters" : undefined} onChange={(e) => set({ [k]: upper ? e.target.value.toUpperCase().replace(/\s/g, "") : e.target.value })} /></label>;
  const area = (k: "address" | "quote_terms" | "invoice_terms", label: string, rows: number) => <label>{label}<textarea className="plain" name={k} rows={rows} maxLength={3000} value={f[k]} onChange={(e) => set({ [k]: e.target.value })} /></label>;

  async function submit() {
    if (!f.name.trim()) return setError("Enter the company name");
    if (f.gstin && !validGstin(f.gstin)) return setError("The GST number is not right. Check every letter and number");
    if (f.pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(f.pan)) return setError("The PAN should look like ABCDE1234F");
    if (f.ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(f.ifsc)) return setError("The IFSC code should look like HDFC0001234");
    if (f.upi && !/^[\w.-]+@[\w.-]+$/.test(f.upi)) return setError("The UPI ID should look like name@bank");
    const clean = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typeof v === "string" ? v.trim() : v])) as Company;
    if (clean.gstin) clean.state = clean.gstin.slice(0, 2);
    setBusy(true);
    try { await saveCompany(clean); saved(clean); } catch (e) { setError(message(e)); setBusy(false); }
  }
  return (
    <dialog ref={dialog} className="card" aria-labelledby="company-title" onCancel={(e) => { e.preventDefault(); leave(); }}>
      <form noValidate autoComplete="off" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <h1 id="company-title">Company details</h1>
        <p className="hint">These are printed on every new quotation, invoice and receipt. Bills you already made do not change.</p>
        {field("name", "Company name, as registered")}
        {area("address", "Address", 3)}
        <div className="two">{field("phone", "Phone", 40)}{field("email", "Email")}{field("website", "Website (optional)")}<Pick label="State" value={f.state} onChange={(state) => set({ state })} options={stateOptions} /></div>
        <fieldset><legend>Tax numbers</legend><div className="two">{field("gstin", "GST number (if you have one)", 15, true)}{field("pan", "PAN (optional)", 10, true)}{field("cin", "CIN (for a Pvt. Ltd. company)", 21, true)}{field("first_invoice", "First invoice number (optional)", 6)}</div>
          <p className="hint">If you already made 12 invoices this year outside this app, write 13 as the first number.</p></fieldset>
        <fieldset><legend>How clients pay you</legend><div className="two">{field("bank", "Bank name")}{field("account_name", "Account name")}{field("account", "Account number", 30)}{field("ifsc", "IFSC code", 11, true)}</div>
          {field("upi", "UPI ID, for the scan-to-pay code on invoices")}</fieldset>
        <fieldset><legend>Signature</legend>{field("signer", "Name and post under the signature (optional)", 60)}
          <label className="tick"><input type="checkbox" checked={f.stamp} onChange={(e) => set({ stamp: e.target.checked })} />Print the company stamp</label></fieldset>
        <fieldset><legend>Usual terms</legend>{area("quote_terms", "On quotations, one on each line", 6)}{area("invoice_terms", "On invoices, one on each line", 2)}</fieldset>
        {error && <p className="notice bad" role="alert">{error}</p>}
        <div className="chips"><button className="primary" disabled={busy}>{busy ? "Saving…" : "Save details"}</button><button type="button" disabled={busy} onClick={leave}>Cancel</button></div>
      </form>
    </dialog>
  );
}

const EMPTY: Service = { name: "", details: "", unit: "project", price: null, sac: "998314" };
export function ServiceList({ own, close, refresh }: { own: Service[]; close: () => void; refresh: () => Promise<void> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [f, setF] = useState<Service>();
  const [price, setPrice] = useState("");
  const [note, setNote] = useState<{ text: string; bad?: boolean }>();
  const [busy, setBusy] = useState(false);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const q = query.trim().toLowerCase(), all = mergeServices(own).filter((s) => `${s.name} ${s.group}`.toLowerCase().includes(q));
  const open = (s: Service) => { setF({ id: s.id, name: s.name, details: s.details, unit: s.unit, price: s.price, sac: s.sac }); setPrice(s.price ? String(s.price) : ""); setNote(undefined); dialog.current?.scrollTo(0, 0); };
  const set = (change: Partial<Service>) => { setF({ ...f!, ...change }); setNote(undefined); };
  const back = () => { if (f) setF(undefined); else close(); };

  async function run(work: () => Promise<void>, text: string) {
    setBusy(true);
    try { await work(); await refresh(); setF(undefined); setNote({ text }); } catch (e) { setNote({ text: message(e), bad: true }); }
    setBusy(false);
  }
  function submit() {
    const n = price.trim() ? parseAmount(price) : null;
    if (!f!.name.trim()) return setNote({ text: "Write the name of the service", bad: true });
    if (n === undefined) return setNote({ text: "Enter the price, like 25000", bad: true });
    run(() => saveService({ ...f!, price: n }, own), `${f!.name.trim()} is saved.`);
  }
  const alert = note && <p className={note.bad ? "notice bad" : "notice"} role={note.bad ? "alert" : "status"}>{note.text}</p>;

  return (
    <dialog ref={dialog} className="card" aria-labelledby="services-title" onCancel={(e) => { e.preventDefault(); back(); }}>
      {f ? (
        <form noValidate autoComplete="off" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <h1 id="services-title">{f.name || "New service"}</h1>
          <label>Name<input name="service-name" value={f.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} /></label>
          <label>What is included (one point on each line)<textarea className="plain" rows={5} value={f.details} maxLength={1500} onChange={(e) => set({ details: e.target.value })} /></label>
          <div className="two">
            <label>Your price (₹)<input name="service-price" inputMode="decimal" value={price} maxLength={14} placeholder="Ask each time" onChange={(e) => { setPrice(e.target.value); setNote(undefined); }} /></label>
            <Pick label="For one" value={f.unit} onChange={(unit) => set({ unit })} options={UNITS.map((u) => ({ value: u, label: u }))} />
          </div>
          <label>SAC or HSN code, for GST<input inputMode="numeric" value={f.sac} maxLength={8} onChange={(e) => set({ sac: e.target.value.replace(/\D/g, "") })} /></label>
          {alert}
          <div className="chips"><button className="primary" disabled={busy}>{busy ? "Saving…" : "Save service"}</button><button type="button" onClick={back}>Back</button>
            {f.id && <button type="button" className="danger" disabled={busy} onClick={() => { if (confirm(`Delete ${f.name} from your services? Bills you already made do not change.`)) run(() => deleteService(f.id!), `${f.name} is deleted.`); }}>Delete</button>}</div>
        </form>
      ) : (
        <>
          <div className="head"><h1 id="services-title">Services and prices</h1><button className="round" onClick={close} aria-label="Close"><Icon name="close" /></button></div>
          {alert}
          <button className="primary" onClick={() => open(EMPTY)}><Icon name="plus" />Add own service</button>
          <label><span className="sr">Search services</span><input type="search" value={query} placeholder="Search services" onChange={(e) => setQuery(e.target.value)} /></label>
          {[...new Set(all.map((s) => s.group))].map((g) => (
            <section key={g}><h2>{g}</h2>
              <ul className="entries sent two-col">{all.filter((s) => s.group === g).map((s) => <li key={s.name}><div><button className="cover" onClick={() => open(s)}>{s.name}</button><small>{s.price === null ? "No price yet" : `${rupees(s.price)} per ${s.unit}`}</small></div><Icon name="arrow" /></li>)}</ul>
            </section>
          ))}
        </>
      )}
    </dialog>
  );
}
