"use client";
import { useEffect, useRef, useState } from "react";
import { message, supabase } from "../lib/client.ts";
import { parseAmount, rupees } from "../lib/expenses.ts";
import { addMonths, today } from "../lib/letter.ts";
import { phoneDigits, PLANS, split, STATUS, sum, type Payment, type Project } from "../lib/projects.ts";
import { webLink } from "../lib/vault.ts";
import { DatePick } from "./pickers";

export type Draft = Omit<Project, "id" | "rev">;
type Row = { amount: string; due_on: string; paid_on: string | null };
const rows = (list: Payment[]): Row[] => list.map((p) => ({ ...p, amount: String(p.amount) }));

export default function ProjectForm({ old, status = "live", people, close, save }: { old?: Project; status?: Project["status"]; people: string[]; close: () => void; save: (p: Draft) => Promise<void> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [f, setF] = useState(() => ({
    name: old?.name ?? "", handled_by: old?.handled_by ?? "", client_name: old?.client_name ?? "", client_phone: old?.client_phone ?? "", link: old?.link ?? "",
    status: old?.status ?? status, amount: old?.amount ? String(old.amount) : "", ends_on: old?.ends_on ?? "", finished_on: old?.finished_on ?? "", notes: old?.notes ?? "",
  }));
  const [plan, setPlan] = useState<Project["plan"]>(old?.plan ?? "full");
  const [partners, setPartners] = useState<string[]>([]);
  const [list, setList] = useState<Row[]>(() => rows(old?.payments ?? []));
  const [changed, setChanged] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
    dialog.current?.querySelector("input")?.focus();
    supabase.from("partners").select("name").then(({ data }) => setPartners((data ?? []).map((p) => p.name)));
  }, []);

  const touch = () => { setChanged(true); setError(""); };
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { setF({ ...f, [k]: e.target.value }); touch(); };
  const edit = (i: number, change: Partial<Row>) => { setList(list.map((r, n) => (n === i ? { ...r, ...change } : r))); touch(); };
  const leave = () => { if (!busy && (!changed || confirm("Close without saving what you typed?"))) close(); };

  const amount = f.amount.trim() ? parseAmount(f.amount) : 0;
  const planned = sum(list.map((r) => ({ amount: parseAmount(r.amount) ?? 0 })));
  const left = Math.round(((amount ?? 0) - planned) * 100) / 100;
  const done = f.status === "done";
  const paidDate = () => (done && f.finished_on) || today();
  const start = () => list.find((r) => r.due_on)?.due_on ?? today();
  const divide = (n: number) => {
    if (!amount) return setError("Enter the project amount first");
    if (list.some((r) => r.paid_on) && !confirm("This replaces the instalments below, including the ones marked paid. Continue?")) return;
    setList(rows(split(amount, n, start()))); touch();
  };

  async function submit() {
    const name = f.name.trim().replace(/\s+/g, " ");
    if (!name) return setError("Write the project name");
    if (f.client_phone.trim() && !phoneDigits(f.client_phone)) return setError("Check the client number. It needs 10 digits, or a country code");
    if (f.link.trim() && !webLink(f.link)) return setError("The link should look like https://example.com");
    if (amount === undefined) return setError("Enter the amount like 50000 or 50,000");
    if (list.some((r) => r.paid_on === "")) return setError("Choose the date each payment was received");
    let payments: Payment[] = [];
    if (plan === "open") {
      if (list.some((r) => !parseAmount(r.amount))) return setError("Enter an amount for every payment received");
      if (left < 0) return setError(`The payments received are ${rupees(-left)} more than the project amount`);
      payments = list.map((r) => ({ amount: parseAmount(r.amount)!, due_on: "", paid_on: r.paid_on }));
    } else if (plan === "parts") {
      if (!list.length || list.some((r) => !parseAmount(r.amount))) return setError("Enter an amount for every instalment");
      if (left) return setError(left > 0 ? `The instalments are ${rupees(left)} less than the project amount` : `The instalments are ${rupees(-left)} more than the project amount`);
      payments = list.map((r) => ({ amount: parseAmount(r.amount)!, due_on: r.due_on, paid_on: r.paid_on }));
    } else if (amount) payments = [{ amount, due_on: f.ends_on, paid_on: list.length === 1 ? list[0].paid_on : null }];
    setBusy(true);
    try {
      await save({ ...f, name, plan, handled_by: f.handled_by.trim(), finished_on: (done && f.finished_on) || null, client_name: f.client_name.trim(), client_phone: f.client_phone.trim(), link: f.link.trim(), notes: f.notes.trim(), ends_on: f.ends_on || null, amount, payments, accounts: old?.accounts ?? [] });
    } catch (e) { setError(message(e)); setBusy(false); }
  }

  function choose(next: Project["plan"]) {
    if (next === plan) return;
    const paid = list.filter((r) => r.paid_on !== null);
    if (next === "full" && list.length > 1 && !confirm("Switch to one full payment? The payments below will be removed when you save.")) return;
    if (next === "full") setList([]);
    if (next === "open") setList(paid); // only what has been received
    if (next === "parts" && plan === "full" && !paid.length) setList(amount ? rows(split(amount, 2, today())) : [{ amount: "", due_on: "", paid_on: null }]);
    setPlan(next); touch();
  }
  const paidOn = (r: Row, i: number) => <DatePick label="Paid on" value={r.paid_on ?? ""} max={today()} onChange={(paid_on) => edit(i, { paid_on })} />;

  return (
    <dialog ref={dialog} className="card" aria-labelledby="project-title" onCancel={(e) => { e.preventDefault(); leave(); }}>
      <form noValidate autoComplete="off" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <h1 id="project-title">{old ? "Edit project" : "Add a project"}</h1>
        <fieldset>
          <legend className="sr">Status</legend>
          <div className="chips">{(Object.keys(STATUS) as Project["status"][]).map((s) => <button type="button" key={s} aria-pressed={f.status === s} onClick={() => { setF({ ...f, status: s }); touch(); }}>{STATUS[s]}</button>)}</div>
        </fieldset>
        <div className="two">
          <label>Project name<input name="name" value={f.name} maxLength={80} placeholder="Clinic website" onChange={set("name")} /></label>
          <label>Handled by<input name="handler" list="people" value={f.handled_by} maxLength={100} placeholder="Who is working on it" onChange={set("handled_by")} /></label>
        </div>
        <datalist id="people">{[...new Set([...partners, ...people])].map((p) => <option key={p} value={p} />)}</datalist>
        <div className="two">
          <label>Client name<input name="client" value={f.client_name} maxLength={100} onChange={set("client_name")} /></label>
          <label>Client number<input name="phone" type="tel" value={f.client_phone} maxLength={30} placeholder="98765 43210" onChange={set("client_phone")} /></label>
        </div>
        <label>Website link (optional)<input name="link" value={f.link} maxLength={500} inputMode="url" autoCapitalize="none" placeholder="https://" onChange={set("link")} /></label>
        <div className="two">
          <label>Total amount (₹)<input name="amount" className="money" inputMode="decimal" value={f.amount} maxLength={14} placeholder="50000" onChange={set("amount")} /></label>
          {done
            ? <DatePick label="Finished on" value={f.finished_on} clear onChange={(finished_on) => { setF({ ...f, finished_on }); touch(); }} />
            : <DatePick label="End date (approx.)" value={f.ends_on} ahead clear onChange={(ends_on) => { setF({ ...f, ends_on }); touch(); }} />}
        </div>
        <fieldset>
          <legend>{done ? "How did the client pay?" : "How will the client pay?"}</legend>
          <div className="chips">{(Object.keys(PLANS) as Project["plan"][]).map((p) => <button type="button" key={p} aria-pressed={plan === p} onClick={() => choose(p)}>{PLANS[p]}</button>)}</div>
          {plan === "full" && !!amount && (
            <div className="two">
              <label className="tick"><input type="checkbox" checked={list.length === 1 && list[0].paid_on !== null} onChange={(e) => { setList([{ amount: f.amount, due_on: f.ends_on, paid_on: e.target.checked ? paidDate() : null }]); touch(); }} />Already paid</label>
              {list.length === 1 && list[0].paid_on !== null && paidOn(list[0], 0)}
            </div>
          )}
          {plan === "parts" && <div className="chips"><span className="hint">Split equally, monthly:</span>{[2, 3, 4, 6].map((n) => <button type="button" key={n} aria-label={`Split into ${n}`} onClick={() => divide(n)}>{n}</button>)}</div>}
          {plan === "open" && <p className="hint">No fixed dates. Add each payment when it comes, here or on the project’s card.</p>}
          {plan !== "full" && (
            <>
              {list.map((r, i) => (
                <div className="part" key={i}>
                  <label>{plan === "open" ? "Received" : `Instalment ${i + 1}`} (₹)<input inputMode="decimal" value={r.amount} maxLength={14} onChange={(e) => edit(i, { amount: e.target.value })} /></label>
                  {r.paid_on !== null ? paidOn(r, i) : <DatePick label="Due date" value={r.due_on} ahead clear onChange={(due_on) => edit(i, { due_on })} />}
                  {plan === "parts" ? <label className="tick"><input type="checkbox" checked={r.paid_on !== null} onChange={(e) => edit(i, { paid_on: e.target.checked ? (done && r.due_on) || paidDate() : null })} />Paid</label> : <span />}
                  <button type="button" aria-label={`Remove ${plan === "open" ? "payment" : "instalment"} ${i + 1}`} onClick={() => { setList(list.filter((_, n) => n !== i)); touch(); }}>Remove</button>
                </div>
              ))}
              <div className="chips">
                {plan === "open"
                  ? <button type="button" onClick={() => { setList([...list, { amount: "", due_on: "", paid_on: paidDate() }]); touch(); }}>Add a payment received</button>
                  : <button type="button" onClick={() => { const last = list.at(-1)?.due_on; setList([...list, { amount: left > 0 ? String(left) : "", due_on: last ? addMonths(last, 1) : "", paid_on: null }]); touch(); }}>Add an instalment</button>}
                {!!amount && (plan === "open" || list.length > 0) && (
                  <span className="hint" role="status">{left < 0 ? `${rupees(-left)} too much` : plan === "open" ? (left ? `${rupees(left)} left to receive` : "Fully paid") : left ? `${rupees(left)} still to divide` : `Adds up to ${rupees(amount)}`}</span>
                )}
              </div>
            </>
          )}
        </fieldset>
        <label>Notes (optional)<textarea className="plain" rows={2} value={f.notes} maxLength={5000} placeholder="Not for passwords. Those go in Accounts." onChange={set("notes")} /></label>
        {error && <p className="notice bad" role="alert">{error}</p>}
        <div className="chips">
          <button className="primary" disabled={busy}>{busy ? "Saving…" : "Save project"}</button>
          <button type="button" disabled={busy} onClick={leave}>Cancel</button>
        </div>
      </form>
    </dialog>
  );
}
