"use client";
import { useEffect, useRef, useState } from "react";
import { message } from "../lib/client.ts";
import { ledger, pairs, splitEqually } from "../lib/balance.ts";
import { CATEGORIES, parseAmount, rupees, total, type Expense, type Partner, type Share, type Transfer } from "../lib/expenses.ts";
import { today } from "../lib/letter.ts";
import { clientLabel, costsOf, STATUS, sum, type Project } from "../lib/projects.ts";
import { saveExpense, saveTransfer, scanReceipt } from "../lib/receipts.ts";
import type { Move } from "./between";

const PAYER = "last-payer"; // this phone's usual payer, so it is one tap less

/** Adds or changes money spent (an expense) or money moved (a transfer). */
export default function ExpenseForm({ partners, projects, project, expenses, transfers, old, oldMove, move, shared, close, saved }: {
  partners: Partner[]; projects: Project[]; project?: string; expenses: Expense[]; transfers: Transfer[]; old?: Expense; oldMove?: Transfer; move?: Partial<Move>; shared?: Blob; close: () => void; saved: (text: string, moved: boolean) => void;
}) {
  const people = partners.filter((p) => !p.is_company), company = partners.find((p) => p.is_company)?.id;
  const [moving, setMoving] = useState(!!oldMove || !!move);
  const dialog = useRef<HTMLDialogElement>(null);
  const [picture, setPicture] = useState(shared);
  const [f, setF] = useState(() => {
    const last = localStorage.getItem(PAYER);
    return {
      amount: String(old?.amount ?? oldMove?.amount ?? move?.amount ?? ""), spent_on: old?.spent_on ?? oldMove?.moved_on ?? today(), reason: old?.reason ?? oldMove?.note ?? "", category: old?.category ?? "Other",
      paid_by: old?.paid_by ?? partners.find((p) => p.id === last)?.id ?? "", personal_for: old?.personal_for ?? null, project_id: old?.project_id ?? project ?? "",
      from_id: oldMove?.from_id ?? move?.from_id ?? "", to_id: oldMove?.to_id ?? move?.to_id ?? "", to_keep: oldMove?.to_keep ?? false,
    };
  });
  const [splitting, setSplitting] = useState(!!old?.split.length);
  const [among, setAmong] = useState<string[]>(() => old?.split.length ? old.split.map((s) => s.id) : people.map((p) => p.id));
  // Own amounts, as typed. Undefined means equal parts.
  const [own, setOwn] = useState<Record<string, string> | undefined>(() => {
    if (!old?.split.length || JSON.stringify(old.split) === JSON.stringify(splitEqually(old.amount, old.split.map((s) => s.id)))) return;
    return Object.fromEntries(old.split.map((s) => [s.id, String(s.amount)]));
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    dialog.current?.showModal();
    dialog.current?.querySelector<HTMLInputElement>(".money")?.focus();
  }, []);
  const [scan, setScan] = useState<{ text: string; warn?: boolean }>();
  const typed = useRef(new Set<string>()); // the screenshot never overwrites what the person entered
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const next = picture && URL.createObjectURL(picture);
    setUrl(next);
    const stop = new AbortController();
    if (picture && !old && !oldMove) read(picture, stop.signal);
    return () => { stop.abort(); if (next) URL.revokeObjectURL(next); };
  }, [picture]);

  async function read(picture: Blob, signal: AbortSignal) {
    setScan({ text: "Reading the screenshot… You can start typing too." });
    try {
      const { unpaid, amount, ...found } = await scanReceipt(picture, signal);
      if (signal.aborted) return;
      const values = Object.entries({ ...found, amount: amount && String(amount) }).filter(([k, v]) => v && !typed.current.has(k));
      setF((now) => ({ ...now, ...Object.fromEntries(values) }));
      if (unpaid) setScan({ text: "This screenshot says the payment failed or is still pending. Check before saving.", warn: true });
      else if (amount) setScan({ text: "Filled from the screenshot. Please check the amount before saving." });
      else setScan({ text: "The amount was not clear in this screenshot. Please type it.", warn: true });
    } catch (e) {
      if (!signal.aborted) setScan({ text: `${message(e)} Please type the details.`, warn: true });
    }
  }

  const set = (change: Partial<typeof f>) => {
    Object.keys(change).forEach((k) => typed.current.add(k));
    setF((now) => ({ ...now, ...change }));
    setError("");
  };
  const amount = parseAmount(f.amount);
  const name = (id: string) => partners.find((p) => p.id === id)?.name ?? "";
  const shares: Share[] = !splitting || !among.length ? [] : own ? among.map((id) => ({ id, amount: parseAmount(own[id] ?? "") ?? 0 })) : splitEqually(amount ?? 0, among);
  const undivided = Math.round(((amount ?? 0) - total(shares)) * 100) / 100;
  const debts = shares.filter((s) => s.id !== f.paid_by && s.amount > 0);
  const client = !splitting && !f.personal_for ? projects.find((p) => p.id === f.project_id) : undefined;
  // What will be left between the two once this transfer is saved.
  const after = moving && amount && f.from_id && f.to_id && !f.to_keep && pairs(ledger(expenses, [...transfers.filter((t) => t.id !== oldMove?.id),
    { id: "", amount, from_id: f.from_id, to_id: f.to_id, moved_on: f.spent_on, note: "", to_keep: false, receipt: null }], company)).find((p) => [p.owes, p.to].includes(f.from_id) && [p.owes, p.to].includes(f.to_id));
  const twin = !old && !moving && amount && expenses.find((e) => e.amount === amount && e.spent_on === f.spent_on && e.paid_by === f.paid_by);

  async function save() {
    if (!amount) return setError("Enter the amount, like 500 or 1,250.50");
    if (!f.spent_on) return setError("Choose the date");
    const reason = f.reason.trim();
    if (moving) {
      if (!f.from_id) return setError("Choose where the money came from");
      if (!f.to_id) return setError("Choose where the money went");
    } else {
      if (!reason) return setError("Write what the payment was for");
      if (!f.paid_by) return setError("Choose who paid");
      if (splitting) {
        if (!among.length) return setError("Tick who to split it between");
        if (shares.some((s) => !s.amount)) return setError("Enter an amount for each person, or untick who is not part of it");
        if (undivided) return setError(undivided > 0 ? `${rupees(undivided)} is still not divided` : `The parts are ${rupees(-undivided)} more than the amount`);
      }
    }
    setBusy(true);
    try {
      if (moving) {
        await saveTransfer({ amount, moved_on: f.spent_on, from_id: f.from_id, to_id: f.to_id, note: reason, to_keep: f.to_keep, receipt: oldMove?.receipt ?? null }, picture, oldMove);
        return saved(`${rupees(amount)} from ${name(f.from_id)} to ${name(f.to_id)} is saved.`, true);
      }
      const many = shares.length > 1; // one person ticked is the same as personal for that person
      await saveExpense({
        amount, spent_on: f.spent_on, reason, category: f.category, paid_by: f.paid_by, receipt: old?.receipt ?? null,
        personal_for: splitting ? (many ? null : shares[0].id) : f.personal_for, split: many ? shares : [], project_id: splitting || f.personal_for ? null : f.project_id || null,
      }, picture, old);
      localStorage.setItem(PAYER, f.paid_by);
      saved(`${rupees(amount)} for ${reason} is saved.`, false);
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  }

  const choice = (label: string, on: boolean, change: Partial<typeof f>) =>
    <button type="button" key={label} aria-pressed={on} onClick={() => set(change)}>{label}</button>;

  return (
    <dialog ref={dialog} className="card" aria-labelledby="expense-title" onCancel={(e) => { e.preventDefault(); if (!busy) close(); }}>
      <form noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
        <h1 id="expense-title">{old ? "Edit expense" : oldMove ? "Edit transfer" : moving ? "Add a transfer" : "Add an expense"}</h1>
        {!old && !oldMove && (
          <div className="switch wide" role="group" aria-label="What to add">
            <button type="button" aria-pressed={!moving} onClick={() => { setMoving(false); setError(""); }}>Expense</button>
            <button type="button" aria-pressed={moving} onClick={() => { setMoving(true); setError(""); }}>Transfer</button>
          </div>
        )}
        {moving && <p className="hint">Money moved from one account to another. It is not counted as spending.</p>}
        {url && <a href={url} target="_blank" rel="noreferrer"><img className="shot" src={url} alt="Payment screenshot, opens full size" /></a>}
        <label>{picture ? "Screenshot attached. Choose a file only to change it" : (old ?? oldMove)?.receipt ? "Screenshot saved. Choose a file only to change it" : "Payment screenshot (optional)"}
          <input type="file" accept="image/*" onChange={(e) => setPicture(e.target.files?.[0] ?? picture)} />
        </label>
        {scan && <p className={scan.warn ? "notice warn" : "notice"} role="status">{scan.text}</p>}
        <div className="two">
          <label>Amount (₹)<input className="money" inputMode="decimal" value={f.amount} maxLength={14} placeholder="500" autoComplete="off" onChange={(e) => set({ amount: e.target.value })} /></label>
          <label>Date<input type="date" value={f.spent_on} onChange={(e) => set({ spent_on: e.target.value })} /></label>
        </div>
        {moving && (
          <>
            <fieldset>
              <legend>From</legend>
              <div className="chips">{partners.map((p) => choice(p.name, f.from_id === p.id, { from_id: p.id, to_id: f.to_id === p.id ? "" : f.to_id }))}</div>
            </fieldset>
            <fieldset>
              <legend>To</legend>
              <div className="chips">{partners.filter((p) => p.id !== f.from_id).map((p) => choice(p.name, f.to_id === p.id, { to_id: p.id }))}</div>
            </fieldset>
          </>
        )}
        <label>{moving ? "Note (optional)" : "What was it for?"}<input value={f.reason} maxLength={300} placeholder={moving ? "Needed for travel" : "Laptop repair"} onChange={(e) => set({ reason: e.target.value })} /></label>
        {moving ? (
          <>
            <label className="tick"><input type="checkbox" checked={f.to_keep} onChange={(e) => set({ to_keep: e.target.checked })} /><span>{f.to_id ? name(f.to_id) : "They"} can keep it<small>For salary, profit or a gift. Nobody has to give it back.</small></span></label>
            {after && <p className="notice" role="status">After this, {after.sum ? (after.to === company ? `${name(after.owes)} has ${rupees(after.sum)} of company money.` : `${name(after.owes)} owes ${name(after.to)} ${rupees(after.sum)}.`) : `${name(after.owes)} and ${name(after.to)} are settled.`}</p>}
          </>
        ) : (<>
        <label>Category
          <select value={f.category} onChange={(e) => set({ category: e.target.value })}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
        </label>
        <fieldset>
          <legend>Who paid?</legend>
          <div className="chips">{partners.map((p) => choice(p.name, f.paid_by === p.id, { paid_by: p.id }))}</div>
        </fieldset>
        <fieldset>
          <legend>For whom?</legend>
          <div className="chips">
            <button type="button" aria-pressed={!splitting && !f.personal_for} onClick={() => { setSplitting(false); set({ personal_for: null }); }}>Company</button>
            {partners.filter((p) => !p.is_company || p.id === f.personal_for).map((p) => <button type="button" key={p.id} aria-pressed={!splitting && f.personal_for === p.id} onClick={() => { setSplitting(false); set({ personal_for: p.id }); }}>{p.name}, personal</button>)}
            {people.length > 1 && <button type="button" aria-pressed={splitting} onClick={() => { setSplitting(true); setError(""); }}>Split between us</button>}
          </div>
          {!splitting && !f.personal_for && (projects.length > 0 ? (
            <label>Client project (optional)
              <select value={f.project_id} onChange={(e) => set({ project_id: e.target.value })}>
                <option value="">Not for a client</option>
                {(["live", "paused", "done"] as const).map((s) => {
                  const list = projects.filter((p) => p.status === s).sort((a, b) => clientLabel(a).localeCompare(clientLabel(b)));
                  return list.length > 0 && <optgroup key={s} label={STATUS[s]}>{list.map((p) => <option key={p.id} value={p.id}>{clientLabel(p)}</option>)}</optgroup>;
                })}
              </select>
            </label>
          ) : <p className="hint">Add a client in Projects, and you can choose them here.</p>)}
          {client && !!amount && <p className="notice" role="status">The cost of {client.name} will be {rupees(sum([...costsOf(client.id, expenses).filter((e) => e.id !== old?.id), { amount }]))}.</p>}
          {splitting && (
            <div className="sharing">
              <div className="switch wide" role="group" aria-label="How to split">
                <button type="button" aria-pressed={!own} onClick={() => { setOwn(undefined); setError(""); }}>Equally</button>
                <button type="button" aria-pressed={!!own} onClick={() => { if (!own) setOwn(Object.fromEntries(shares.map((s) => [s.id, s.amount ? String(s.amount) : ""]))); setError(""); }}>Own amounts</button>
              </div>
              {partners.filter((p) => !p.is_company || among.includes(p.id)).map((p) => {
                const on = among.includes(p.id);
                return (
                  <div className="share" key={p.id}>
                    <label className="tick"><input type="checkbox" checked={on} onChange={() => { setAmong(partners.map((x) => x.id).filter((id) => (id === p.id ? !on : among.includes(id)))); setError(""); }} />{p.name}</label>
                    {on && (own ? <input inputMode="decimal" aria-label={`${p.name}’s part`} value={own[p.id] ?? ""} maxLength={14} placeholder="0" autoComplete="off" onChange={(e) => { setOwn({ ...own, [p.id]: e.target.value }); setError(""); }} /> : <b>{rupees(shares.find((s) => s.id === p.id)?.amount ?? 0)}</b>)}
                  </div>
                );
              })}
              {own && !!amount && undivided !== 0 && <p className="hint" role="status">{undivided > 0 ? `${rupees(undivided)} still to divide` : `${rupees(-undivided)} too much`}</p>}
              {f.paid_by && debts.length > 0 && !undivided && <p className="notice" role="status">{debts.map((s) => `${name(s.id)} will owe ${name(f.paid_by)} ${rupees(s.amount)}`).join(". ")}.</p>}
            </div>
          )}
        </fieldset>
        </>)}
        {twin && <p className="notice warn" role="status">You already have {rupees(twin.amount)} on this date: “{twin.reason}”. Save only if this is a different payment.</p>}
        {error && <p className="notice bad" role="alert">{error}</p>}
        <div className="chips">
          <button className="primary" disabled={busy}>{busy ? "Saving…" : moving ? "Save transfer" : "Save expense"}</button>
          <button type="button" disabled={busy} onClick={close}>Cancel</button>
        </div>
      </form>
    </dialog>
  );
}
