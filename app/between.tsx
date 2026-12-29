"use client";
import { useState } from "react";
import type { Pair } from "../lib/balance.ts";
import { monthName, rupees, total, type Expense, type Partner, type Transfer } from "../lib/expenses.ts";
import { longDate } from "../lib/letter.ts";
import { DateTile } from "./date-tile";
import { Art, Icon } from "./icons";

export type Move = { from_id: string; to_id: string; amount?: number };

/** Who owes whom, the company's money, and every transfer. */
export default function Between({ partners, balance, transfers, alert, add, edit, remove, view }: {
  partners: Partner[]; balance: Pair[]; transfers: Transfer[]; alert: React.ReactNode;
  add: (move?: Move) => void; edit: (t: Transfer) => void; remove: (t: Transfer) => void; view: (t: Transfer) => void;
}) {
  const [who, setWho] = useState("");
  const name = (id: string) => partners.find((p) => p.id === id)?.name ?? "";
  const company = partners.find((p) => p.is_company)?.id;
  const people = balance.filter((p) => p.owes !== company && p.to !== company), office = balance.filter((p) => p.owes === company || p.to === company);
  const shown = transfers.filter((t) => !who || t.from_id === who || t.to_id === who);
  const months = [...new Set(shown.map((t) => t.moved_on.slice(0, 7)))].sort().reverse();
  const card = (p: Pair) => <PairCard key={p.owes + p.to} p={p} name={name} company={company} settle={() => add({ from_id: p.owes, to_id: p.to, amount: p.sum })} />;

  return (
    <>
      <section className="between coral">
        <div className="head"><h1>Who owes whom</h1><button className="primary" onClick={() => add()}><Icon name="plus" />Add transfer</button></div>
        {people.length ? <div className="pairs">{people.map(card)}</div>
          : <div className="debt calm"><p>Nobody owes anyone. Split an expense or add a transfer, and it is worked out here.</p></div>}
      </section>
      {alert}
      {company ? office.length > 0 && (
        <section className="between sand">
          <h2>Company money</h2>
          <div className="pairs">{office.map(card)}</div>
        </section>
      ) : <p className="notice warn">To see company money here, open Spending, then Partners, and choose which one is the company’s account.</p>}
      <section className="card">
        <div className="head"><h2>Transfers</h2></div>
        {transfers.length > 0 && (
          <div className="chips" role="group" aria-label="Show transfers of">
            {[{ id: "", name: "All" }, ...partners].map((p) => <button key={p.id} aria-pressed={who === p.id} onClick={() => setWho(p.id)}>{p.name}</button>)}
          </div>
        )}
        {who && <dl className="inout"><div><dt>{name(who)} received</dt><dd>{rupees(total(shown.filter((t) => t.to_id === who)))}</dd></div><div><dt>{name(who)} sent</dt><dd>{rupees(total(shown.filter((t) => t.from_id === who)))}</dd></div></dl>}
        {months.map((m) => {
          const list = shown.filter((t) => t.moved_on.startsWith(m));
          return (
            <div key={m}>
              <h3 className="month">{monthName(m)}<span>{rupees(total(list))} moved</span></h3>
              <ul className="entries" aria-label={`Transfers in ${monthName(m)}`}>
                {list.map((t) => (
                  <li key={t.id}>
                    <DateTile date={t.moved_on} colour="sky" />
                    <div><b className="route">{name(t.from_id)}<Icon name="arrow" /><span className="sr">to</span>{name(t.to_id)}</b>{t.note && <small>{t.note}</small>}{t.to_keep && <small>To keep, not counted in who owes whom</small>}</div>
                    <b className="sum">{rupees(t.amount)}</b>
                    <div className="actions">
                      {t.receipt && <button onClick={() => view(t)}>Screenshot</button>}
                      <button onClick={() => edit(t)} aria-label={`Edit transfer of ${rupees(t.amount)}`}>Edit</button>
                      <button className="danger" onClick={() => remove(t)} aria-label={`Delete transfer of ${rupees(t.amount)}`}>Delete</button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
        {!shown.length && <div className="empty"><Art name="empty" /><p>{who ? `No transfers for ${name(who)}.` : "No transfers yet. Money moved between accounts shows here and is never counted as spending."}</p></div>}
      </section>
    </>
  );
}

const SHOWN = 40;
function PairCard({ p, name, company, settle }: { p: Pair; name: (id: string) => string; company?: string; settle: () => void }) {
  const [all, setAll] = useState(false);
  const text = rupees(p.sum), a = name(p.owes), b = name(p.to);
  const says = !p.sum ? <><b>{a}</b> and <b>{b}</b> are settled</> : p.to === company ? <><b>{a}</b> has company money</> : p.owes === company ? <>The company owes <b>{b}</b></> : <><b>{a}</b> owes <b>{b}</b></>;
  const part = (e: Expense, owes: string) => (e.split.length ? `${name(e.paid_by)} paid ${rupees(e.amount)}, this is ${name(owes)}’s part` : e.personal_for ? `${name(e.paid_by)} paid for ${name(e.personal_for)}` : `${name(e.paid_by)} paid for the company`);
  return (
    <article className={p.sum ? "debt" : "debt calm"}>
      <p>{says}</p>
      {p.sum > 0 && <div className="owed"><b style={{ "--n": text.length } as React.CSSProperties}>{text}</b><button className="dark" onClick={settle} aria-label={`Settle up ${a} and ${b}`}>Settle up</button></div>}
      <details>
        <summary>How it adds up</summary>
        <ul>
          {p.entries.slice(0, all ? undefined : SHOWN).map((e, i) => (
            <li key={i}>
              <div><b>{e.expense ? e.expense.reason : `${name(e.to)} gave ${name(e.owes)}`}</b><small>{longDate(e.date)}</small><small>{e.expense ? part(e.expense, e.owes) : e.transfer!.note}</small></div>
              <span className={e.signed < 0 ? "less" : ""}>{e.signed < 0 ? "− " : "+ "}{rupees(e.amount)}</span>
            </li>
          ))}
          {!all && p.entries.length > SHOWN && <li><button className="link" onClick={() => setAll(true)}>Show {p.entries.length - SHOWN} older</button></li>}
          <li className="end"><b>{p.sum ? "Left" : "Settled"}</b><span>{text}</span></li>
        </ul>
      </details>
    </article>
  );
}
