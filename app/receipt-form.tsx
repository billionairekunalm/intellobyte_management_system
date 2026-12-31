"use client";
import { useEffect, useRef, useState } from "react";
import { saveBill } from "../lib/bill-store.ts";
import { calc, HOW, leftOf, NO_CLIENT, taxOf, sameState, validGstin, type Bill, type BillData, type Company } from "../lib/bills.ts";
import { message, supabase } from "../lib/client.ts";
import { parseAmount, rupees } from "../lib/expenses.ts";
import { today } from "../lib/letter.ts";
import { addPayment, pending, type Project } from "../lib/projects.ts";
import ClientFields, { clientOf } from "./client-fields";
import { DatePick } from "./pickers";

/** Records money that came in, for an invoice or as an advance without one. */
export default function ReceiptForm({ invoice, start, company, projects, bills, close, saved }: {
  invoice?: Bill; start?: Project; company: Company; projects: Project[]; bills: Bill[]; close: () => void; saved: (b: Bill, warning?: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const left = invoice && leftOf(invoice, bills);
  const [client, setClient] = useState(invoice?.data.client ?? (start ? clientOf(start, bills) : NO_CLIENT));
  const [project, setProject] = useState(invoice?.project_id ?? start?.id ?? "");
  const [amount, setAmount] = useState(left ? String(left) : "");
  const [tds, setTds] = useState("");
  const [date, setDate] = useState(today);
  const [how, setHow] = useState("");
  const [reference, setReference] = useState("");
  const [title, setTitle] = useState(invoice?.data.title || start?.name || "");
  const [withGst, setWithGst] = useState(false);
  const [add, setAdd] = useState<boolean>(); // undefined until the person decides
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { dialog.current?.showModal(); }, []);

  const got = parseAmount(amount), cut = tds.trim() ? parseAmount(tds) : 0, all = Math.round(((got ?? 0) + (cut ?? 0)) * 100) / 100;
  const gst: BillData["gst"] = { mode: withGst && !invoice ? "inside" : "none", rate: 18 };
  // A project counts its price, not the GST that goes to the government.
  const whole = invoice && calc(invoice.data);
  const net = whole ? (whole.tax ? Math.round((all * whole.taxable * 100) / whole.total) / 100 : all) : taxOf(all, gst, sameState({ company, client })).taxable;
  const p = projects.find((x) => x.id === project), next = p && net > 0 ? addPayment(p, net, date) : undefined;
  const there = !!p?.payments.some((x) => x.paid_on === date && Math.round(x.amount * 100) === Math.round(net * 100));
  const adding = add ?? (!there && !invoice?.data.renewal); // a renewal is not part of the project's price

  async function submit() {
    if (!client.name.trim()) return setError("Enter the client's name");
    if (client.gstin && !validGstin(client.gstin)) return setError("The client's GST number is not right. Check it, or leave it empty");
    if (!got) return setError("Enter the amount you received, like 5000");
    if (cut === undefined) return setError("The TDS should be an amount, or leave it empty");
    if (left !== undefined && all > left) return setError(`Only ${rupees(left)} is left on this invoice`);
    if (!date) return setError("Choose the date");
    if (!how) return setError("Choose how it was paid");
    if (gst.mode !== "none" && !client.state) return setError("Choose the client's state. GST depends on it");
    setBusy(true);
    let made: Bill;
    try {
      made = await saveBill({ kind: "receipt", issued_on: date, status: "open", project_id: project || null, parent_id: invoice?.id ?? null, total: got, data: {
        company, client: { ...client, name: client.name.trim() }, title: title.trim(), items: [], discount: { kind: "amount", value: 0 }, gst, until: "", intro: "", timeline: "", excluded: "", terms: "", parts: [],
        against: invoice?.number, paid: { amount: got, tds: cut, how, reference: reference.trim(), ...(left !== undefined ? { left: Math.round((left - all) * 100) / 100 } : {}) },
      } });
    } catch (e) { setError(message(e)); return setBusy(false); }
    if (!p || !next || !adding) return saved(made);
    const { data, error } = await supabase.from("projects").update({ ...next, rev: p.rev + 1 }).eq("id", p.id).eq("rev", p.rev).select("id");
    saved(made, error || !data.length ? `The receipt is saved, but the payment was not added to ${p.name}. Please add it in Projects.` : undefined);
  }

  return (
    <dialog ref={dialog} className="card" aria-labelledby="receipt-title" onCancel={(e) => { e.preventDefault(); if (!busy) close(); }}>
      <form noValidate autoComplete="off" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <h1 id="receipt-title">{invoice ? "Record a payment" : "New receipt"}</h1>
        {invoice ? <p>{client.name}, invoice {invoice.number}. <b>{rupees(left!)}</b> is left to pay.</p>
          : <ClientFields client={client} project={project} projects={projects} bills={bills} change={(c, id) => { setClient(c); if (id !== project) { setProject(id); setAdd(undefined); setTitle(projects.find((x) => x.id === id)?.name ?? title); } setError(""); }} />}
        <div className="two">
          <label>Amount received (₹)<input name="amount" className="money" inputMode="decimal" value={amount} maxLength={14} placeholder="5000" onChange={(e) => { setAmount(e.target.value); setError(""); }} /></label>
          <DatePick label="Date" value={date} max={today()} onChange={(v) => { setDate(v); setError(""); }} />
        </div>
        <fieldset>
          <legend>How was it paid?</legend>
          <div className="chips">{HOW.map((h) => <button type="button" key={h} aria-pressed={how === h} onClick={() => { setHow(h); setError(""); }}>{h}</button>)}</div>
        </fieldset>
        <div className="two">
          <label>Reference number (optional)<input value={reference} maxLength={60} placeholder="UPI or cheque number" onChange={(e) => setReference(e.target.value)} /></label>
          <label>TDS cut by client (₹, optional)<input name="tds" inputMode="decimal" value={tds} maxLength={14} placeholder="0" onChange={(e) => { setTds(e.target.value); setError(""); }} /></label>
        </div>
        <label>For (optional)<input name="for" value={title} maxLength={120} placeholder="Website advance" onChange={(e) => setTitle(e.target.value)} /></label>
        {!invoice && company.gstin && <label className="tick"><input type="checkbox" checked={withGst} onChange={(e) => setWithGst(e.target.checked)} /><span>This is an advance with 18% GST inside<small>Makes a GST receipt voucher.</small></span></label>}
        {p && net > 0 && (next ? (
          <label className="tick"><input name="add" type="checkbox" checked={adding} onChange={(e) => setAdd(e.target.checked)} />
            <span>Also add {rupees(net)} to {p.name} in Projects<small>{there ? "This project already has a payment of this amount on this date, so check before you tick it." : `${net < all ? "The GST part is left out. " : ""}After this, ${rupees(Math.round((pending(p) - net) * 100) / 100)} is left in the project.`}</small></span></label>
        ) : <p className="hint">{p.name} has only {rupees(pending(p))} left in Projects, so this payment will not be added there. If the price went up, change it in the project.</p>)}
        {error && <p className="notice bad" role="alert">{error}</p>}
        <div className="chips"><button className="primary" disabled={busy}>{busy ? "Saving…" : "Save receipt"}</button><button type="button" disabled={busy} onClick={close}>Cancel</button></div>
      </form>
    </dialog>
  );
}
