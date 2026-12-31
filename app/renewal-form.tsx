"use client";
import { useEffect, useRef, useState } from "react";
import { message, supabase } from "../lib/client.ts";
import { parseAmount, rupees, type Partner } from "../lib/expenses.ts";
import { longDate, today } from "../lib/letter.ts";
import type { Project } from "../lib/projects.ts";
import { saveExpense } from "../lib/receipts.ts";
import { findDate, saveRenewal } from "../lib/renewal-store.ts";
import { EVERY, hostName, KINDS, nextDue, renewalProblem, span, type Renewal, type RenewalKind } from "../lib/renewals.ts";
import { clientOptions } from "./date-tile";
import { DatePick, Pick } from "./pickers";

/** Reads the real date from the domain registry or from the website's certificate. */
function FindDate({ kind, name, found }: { kind: RenewalKind; name: string; found: (date: string) => void }) {
  const [state, setState] = useState<{ text: string; bad?: boolean; busy?: boolean }>();
  useEffect(() => setState(undefined), [kind, name]);
  if ((kind !== "domain" && kind !== "ssl") || !hostName(name)) return null;
  async function find() {
    setState({ text: "Looking it up…", busy: true });
    try { const date = await findDate(kind as "domain" | "ssl", name); found(date); setState({ text: `The ${kind === "ssl" ? "certificate" : "domain"} ends on ${longDate(date)}.` }); }
    catch (e) { setState({ text: message(e), bad: true }); }
  }
  return (
    <>
      <div className="chips"><button type="button" className="find-date" disabled={state?.busy} onClick={find}>{kind === "ssl" ? "Find the date from the website" : "Find the date for me"}</button></div>
      {state && <p className={state.bad ? "notice warn" : "notice"} role="status">{state.text}</p>}
    </>
  );
}

const money = (n: number | null | undefined) => (n ? String(n) : "");
/** Undefined when something is typed that is not an amount. */
const amount = (text: string) => (text.trim() ? parseAmount(text) : null);
const NAMES: Record<RenewalKind, [string, string]> = {
  domain: ["Domain name", "example.com"], hosting: ["Which website or app?", "example.com"], ssl: ["Which website?", "example.com"],
  maintenance: ["Maintenance of what?", "Clinic website"], subscription: ["Name of the tool", "Google Workspace"], other: ["What is it?", "Trademark"],
};
const KIND_LIST = Object.entries(KINDS) as [RenewalKind, string][];

/** Adds or changes one renewal. */
export function RenewalForm({ old, start, projects, all, close, saved }: { old?: Renewal; start?: Project; projects: Project[]; all: Renewal[]; close: () => void; saved: (r: Renewal) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [f, setF] = useState(() => ({
    kind: old?.kind ?? ("domain" as RenewalKind), name: old?.name ?? "", own: old?.own ?? false, project_id: old?.project_id ?? start?.id ?? "", client_name: old?.client_name ?? (start?.client_name || start?.name) ?? "", client_phone: old?.client_phone ?? start?.client_phone ?? "",
    provider: old?.provider ?? "", notes: old?.notes ?? "", every: String(old?.every ?? 12), due_on: old?.due_on ?? "", auto: old?.auto ?? false, price: money(old?.price), cost: money(old?.cost),
  }));
  const [changed, setChanged] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const set = (change: Partial<typeof f>) => { setF((now) => ({ ...now, ...change })); setChanged(true); setError(""); };
  const leave = () => { if (!busy && (!changed || confirm("Close without saving?"))) close(); };
  const text = (k: "name" | "client_name" | "client_phone" | "provider" | "notes" | "price" | "cost") => ({ name: k, value: f[k], autoComplete: "off", onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set({ [k]: e.target.value }) });
  const twin = f.name.trim() && all.find((r) => r.id !== old?.id && r.kind === f.kind && r.name.toLowerCase() === f.name.trim().toLowerCase());
  const price = f.own ? null : amount(f.price), cost = amount(f.cost), every = Number(f.every);
  const listed = EVERY.some(([n]) => n === every) ? EVERY : [...EVERY, [every, span(every)] as [number, string]];

  async function submit() {
    const wrong = renewalProblem(f) ?? (price === undefined ? "What the client pays should be an amount, like 1500" : cost === undefined ? "What you pay should be an amount, like 900" : undefined);
    if (wrong) return setError(wrong);
    setBusy(true);
    try {
      saved(await saveRenewal({
        kind: f.kind, name: f.kind === "domain" ? hostName(f.name)! : f.name.trim(), own: f.own, project_id: f.own ? null : f.project_id || null, client_name: f.own ? "" : f.client_name.trim(), client_phone: f.own ? "" : f.client_phone.trim(),
        provider: f.provider.trim(), notes: f.notes.trim(), every, due_on: f.due_on, day: old?.due_on === f.due_on ? old.day : Number(f.due_on.slice(8)), auto: f.auto, price: price!, cost: cost!, status: old?.status ?? "active", history: old?.history ?? [],
      }, old));
    } catch (e) { setError(message(e)); setBusy(false); }
  }

  return (
    <dialog ref={dialog} className="card" aria-labelledby="renewal-title" onCancel={(e) => { e.preventDefault(); leave(); }}>
      <form noValidate autoComplete="off" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <h1 id="renewal-title">{old ? "Edit renewal" : "Add a renewal"}</h1>
        <div className="switch wide" role="group" aria-label="For whom">
          <button type="button" aria-pressed={!f.own} onClick={() => set({ own: false })}>For a client</button>
          <button type="button" aria-pressed={f.own} onClick={() => set({ own: true, ...(old || changed ? {} : { kind: "subscription", every: "1" }) })}>Our own</button>
        </div>
        <fieldset>
          <legend>What is it?</legend>
          <div className="chips">{KIND_LIST.map(([k, label]) => <button type="button" key={k} aria-pressed={f.kind === k} onClick={() => set({ kind: k, ...(old ? {} : { every: k === "subscription" ? "1" : "12" }) })}>{label}</button>)}</div>
        </fieldset>
        <label>{NAMES[f.kind][0]}<input {...text("name")} maxLength={120} placeholder={NAMES[f.kind][1]} autoCapitalize={f.kind === "domain" ? "none" : undefined} spellCheck={f.kind === "domain" ? false : undefined} /></label>
        {twin && <p className="notice warn" role="status">You already have {KINDS[f.kind].toLowerCase()} “{twin.name}”, due on {longDate(twin.due_on)}.</p>}
        {!f.own && (
          <>
            {projects.length > 0 && <Pick label="Client" value={f.project_id} none="No client matches. Type the name below."
              onChange={(id) => { const p = projects.find((x) => x.id === id); set({ project_id: id, client_name: p ? p.client_name || p.name : "", client_phone: p?.client_phone ?? "" }); }}
              options={[{ value: "", label: "Type another client" }, ...clientOptions(projects)]} />}
            <div className="two">
              <label>Client’s name<input {...text("client_name")} maxLength={120} /></label>
              <label>Client’s phone (optional)<input {...text("client_phone")} inputMode="tel" maxLength={30} /></label>
            </div>
          </>
        )}
        <div className="two">
          <DatePick label={f.kind === "maintenance" ? "Next payment due" : "Ends or renews on"} value={f.due_on} ahead onChange={(due_on) => set({ due_on })} />
          <Pick label="Renews every" value={f.every} onChange={(every) => set({ every })} options={listed.map(([n, label]) => ({ value: String(n), label }))} />
        </div>
        <FindDate kind={f.kind} name={f.name} found={(due_on) => set({ due_on })} />
        <div className="two">
          {!f.own && <label>Client pays you (₹)<input {...text("price")} inputMode="decimal" maxLength={14} placeholder="0" /></label>}
          <label>You pay (₹)<input {...text("cost")} inputMode="decimal" maxLength={14} placeholder="0" /></label>
          {f.own && <label>Company you pay (optional)<input {...text("provider")} maxLength={100} placeholder="Google" /></label>}
        </div>
        {!f.own && <p className="hint">Both amounts are for {span(every)}. If the client pays the company directly, leave both empty and you will only be reminded.</p>}
        {!f.own && f.kind !== "maintenance" && <label>Bought from (optional)<input {...text("provider")} maxLength={100} placeholder="GoDaddy, Hostinger" /></label>}
        {f.kind !== "maintenance" && <label className="tick"><input type="checkbox" checked={f.auto} onChange={(e) => set({ auto: e.target.checked })} /><span>It renews by itself<small>The money is taken from the card or UPI automatically.</small></span></label>}
        <label>Notes (optional)<textarea {...text("notes")} className="plain" rows={2} maxLength={2000} placeholder="Order number, or whose card is used. Keep passwords in Vault." /></label>
        {error && <p className="notice bad" role="alert">{error}</p>}
        <div className="chips"><button className="primary" disabled={busy}>{busy ? "Saving…" : "Save renewal"}</button><button type="button" disabled={busy} onClick={leave}>Cancel</button></div>
      </form>
    </dialog>
  );
}

const PAYER = "last-payer"; // the same one the expense form remembers

/** Moves the date on, keeps what was paid, and can add the cost to Expenses. */
export function RenewedForm({ r, close, saved }: { r: Renewal; close: () => void; saved: (r: Renewal, warning?: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const next = nextDue(r, today());
  const [date, setDate] = useState(next);
  const [on, setOn] = useState(today);
  const [cost, setCost] = useState(money(r.cost));
  const [partners, setPartners] = useState<Partner[]>([]);
  const [payer, setPayer] = useState("");
  const [add, setAdd] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
    supabase.from("partners").select("id, name, is_company").order("created_at").then(({ data, error }) => {
      if (error) return setError(message(error));
      setPartners(data);
      setPayer(data.find((p) => p.id === localStorage.getItem(PAYER))?.id ?? "");
    });
  }, []);
  const paid = amount(cost);
  // Included for free, it is a cost of the client's project. When the client pays for it, that money is not in the project either.
  const project_id = r.price ? null : r.project_id;

  async function submit() {
    if (paid === undefined) return setError("What you paid should be an amount, like 900");
    if (!date) return setError("Choose the next date");
    if (date <= r.due_on) return setError(`The next date should be after ${longDate(r.due_on)}`);
    if (paid && add && !payer) return setError("Choose who paid, or untick Expenses");
    setBusy(true);
    let done: Renewal;
    try {
      done = await saveRenewal({ ...r, due_on: date, day: date === next ? r.day : Number(date.slice(8)), cost: paid ?? r.cost, history: [{ due_on: r.due_on, day: r.day, on, cost: paid, price: r.price }, ...r.history] }, r);
    } catch (e) { setError(message(e)); return setBusy(false); }
    if (!paid || !add) return saved(done);
    try {
      await saveExpense({ amount: paid, spent_on: on, reason: `${KINDS[r.kind]} renewal: ${r.name}`, category: "Software and subscriptions", paid_by: payer, personal_for: null, split: [], project_id, receipt: null });
      localStorage.setItem(PAYER, payer);
      saved(done);
    } catch (e) { saved(done, `${r.name} is renewed, but ${rupees(paid)} was not added to Expenses. Please add it there. ${message(e)}`); }
  }

  return (
    <dialog ref={dialog} className="card" aria-labelledby="renewed-title" onCancel={(e) => { e.preventDefault(); if (!busy) close(); }}>
      <form noValidate autoComplete="off" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <h1 id="renewed-title">Mark as renewed</h1>
        <p>{KINDS[r.kind]} <b>{r.name}</b>, due on {longDate(r.due_on)}.</p>
        <DatePick label="Next date" value={date} ahead onChange={(d) => { setDate(d); setError(""); }} />
        <FindDate kind={r.kind} name={r.name} found={(d) => { setDate(d); setError(d <= r.due_on ? "The new date is not there yet. If you just renewed it, wait a little and try again, or keep the date you had." : ""); if (d <= r.due_on) setDate(next); }} />
        {(r.kind !== "maintenance" || r.cost) && (
          <>
            <div className="two">
              <label>You paid (₹)<input name="paid" className="money" inputMode="decimal" value={cost} maxLength={14} placeholder="0" onChange={(e) => { setCost(e.target.value); setError(""); }} /></label>
              <DatePick label="Paid on" value={on} max={today()} onChange={(d) => { setOn(d); setError(""); }} />
            </div>
            {!!paid && partners.length > 0 && (
              <>
                <label className="tick"><input name="add" type="checkbox" checked={add} onChange={(e) => { setAdd(e.target.checked); setError(""); }} /><span>Also add {rupees(paid)} to Expenses<small>{project_id ? "It also counts as a cost of this client’s project." : "As a company cost."}</small></span></label>
                {add && <fieldset><legend>Who paid?</legend><div className="chips">{partners.map((p) => <button type="button" key={p.id} aria-pressed={payer === p.id} onClick={() => { setPayer(p.id); setError(""); }}>{p.name}</button>)}</div></fieldset>}
              </>
            )}
          </>
        )}
        {error && <p className="notice bad" role="alert">{error}</p>}
        <div className="chips"><button className="primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button><button type="button" disabled={busy} onClick={close}>Cancel</button></div>
      </form>
    </dialog>
  );
}
