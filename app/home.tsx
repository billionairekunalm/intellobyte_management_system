"use client";
import { useEffect, useState } from "react";
import { message, supabase, type SavedLetter } from "../lib/client.ts";
import { bars, byCategory, filterExpenses, monthName, NO_FILTERS, rupees, total, type Expense } from "../lib/expenses.ts";
import { longDate, today } from "../lib/letter.ts";
import { pending, sum, type Project } from "../lib/projects.ts";
import { loadExpenses } from "../lib/receipts.ts";
import { loadRenewals } from "../lib/renewal-store.ts";
import { soon, type Renewal } from "../lib/renewals.ts";
import Bars from "./bars";
import { DateTile } from "./date-tile";
import { Art, Icon } from "./icons";
import type { Tab } from "./page";
import { loadProjects } from "./projects";
import { RenewalRow } from "./renewals";

const greeting = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; };

export default function Home({ go }: { go: (tab: Tab, add?: boolean | string) => void }) {
  const [expenses, setExpenses] = useState<Expense[]>();
  const [letters, setLetters] = useState<{ month: number; latest: Pick<SavedLetter, "id" | "student_name" | "role_title" | "issue_date">[] }>();
  const [projects, setProjects] = useState<Project[]>();
  const [renewals, setRenewals] = useState<Renewal[]>([]);
  const [error, setError] = useState("");
  const month = today().slice(0, 7);

  useEffect(() => {
    const fail = (e: unknown) => setError(message(e));
    loadExpenses().then(setExpenses, fail);
    loadProjects().then(setProjects, fail);
    loadRenewals().then(setRenewals, fail);
    Promise.all([
      supabase.from("letters").select("id, student_name, role_title, issue_date").order("created_at", { ascending: false }).limit(4),
      supabase.from("letters").select("id", { count: "exact", head: true }).gte("created_at", new Date(`${month}-01T00:00:00`).toISOString()),
    ]).then(([list, count]) => {
      if (list.error || count.error) throw list.error ?? count.error;
      setLetters({ latest: list.data, month: count.count ?? 0 });
    }).catch(fail);
  }, []);

  const owed = sum((projects ?? []).map((p) => ({ amount: pending(p) }))), live = (projects ?? []).filter((p) => p.status === "live").length;
  const near = soon(renewals, today());
  const spent = filterExpenses(expenses ?? [], { ...NO_FILTERS, period: month });
  const top = byCategory(spent)[0];
  // `end` is the comma or full stop after the word, kept on the same line as it.
  const word = (tab: Tab, art: string, text: string, end = "") => <span className="keep"><button className="word" onClick={() => go(tab)}><Art name={art} className="sticker" />{text}</button>{end}</span>;

  return (
    <div className="stack">
      <section className="today">
        <p className="when"><b>{greeting()}</b> {longDate(today())}</p>
        <h1 className="story">
          {!expenses || !letters || !projects ? (error ? "Your office is here, but the latest numbers did not load." : "Getting your office ready…") : (
            <>
              This month you {spent.length ? <>spent {word("expenses", "o-coin", rupees(total(spent)), top ? "," : ".")}{top && <> mostly on {top.category.toLowerCase()}.</>}</> : <>have {word("expenses", "o-coin", "no expenses")} yet.</>}{" "}
              {projects.length > 0 && <>{word("projects", "o-bag", `${live || "No"} project${live === 1 ? "" : "s"}`)} {live === 1 ? "is" : "are"} live{owed > 0 ? <>, with <b>{rupees(owed)}</b> still to receive.</> : "."}{" "}</>}
              You made {word("history", "o-letter", letters.month === 1 ? "1 letter" : `${letters.month || "no"} letters`, ",")} and your logins and documents are safe in the {word("accounts", "o-key", "vault", ".")}
            </>
          )}
        </h1>
        <div className="quick">
          <button className="pill sun" onClick={() => go("expenses", true)}><Icon name="plus" />Add expense</button>
          <button className="pill sky" onClick={() => go("bills", "quote")}><Icon name="plus" />Make quotation</button>
          <button className="pill peri" onClick={() => go("letter")}><Icon name="plus" />Create letter</button>
        </div>
        <Art name="hello" />
      </section>
      {error && <p className="notice bad" role="alert">{error}</p>}
      {near.length > 0 && (
        <section className="card tint-pink">
          <div className="head"><h2>{near.length} renewal{near.length === 1 ? " needs" : "s need"} you</h2><button className="round" aria-label="Open renewals" onClick={() => go("renewals")}><Icon name="arrow" /></button></div>
          <ul className="entries sent bill-list">{near.slice(0, 4).map((r) => <RenewalRow key={r.id} r={r} day={today()} open={() => go("renewals", `open:${r.id}`)} />)}</ul>
          {near.length > 4 && <p>and {near.length - 4} more</p>}
        </section>
      )}
      <div className="split">
        <section className="card">
          <div className="head"><h2>Spending by month</h2><button className="round" aria-label="Open expenses" onClick={() => go("expenses")}><Icon name="arrow" /></button></div>
          <Bars data={bars(expenses ?? [], "", today())} />
          <h2>Latest expenses</h2>
          <ul className="entries">
            {expenses?.slice(0, 4).map((e) => (
              <li key={e.id}><DateTile date={e.spent_on} category={e.category} /><div><b>{e.reason}</b><small>{e.category}</small></div><b className="sum">{rupees(e.amount)}</b></li>
            ))}
          </ul>
          {expenses?.length === 0 && <p className="hint">Your expenses will show here.</p>}
        </section>
        <section className="card tint-peri">
          <div className="head"><h2>Latest letters</h2><button className="round" aria-label="Open letter history" onClick={() => go("history")}><Icon name="arrow" /></button></div>
          <ul className="bubbles">
            {letters?.latest.map((l) => <li key={l.id}><b>{l.student_name}</b><small>{l.role_title}</small><small>{longDate(l.issue_date)}</small></li>)}
          </ul>
          {letters?.latest.length === 0 && <p>Every letter you create will show here.</p>}
        </section>
      </div>
    </div>
  );
}
