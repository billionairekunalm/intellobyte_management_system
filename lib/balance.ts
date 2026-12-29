import { sharesOf, type Expense, type Share, type Transfer } from "./expenses.ts";

const paise = (n: number) => Math.round(n * 100);

/** Equal parts to the paisa. When it does not divide evenly, the first people take one paisa more. */
export function splitEqually(amount: number, ids: string[]): Share[] {
  const all = paise(amount), each = Math.floor(all / ids.length), extra = all - each * ids.length;
  return ids.map((id, i) => ({ id, amount: (each + (i < extra ? 1 : 0)) / 100 }));
}

/** One reason why `owes` has to give `amount` to `to`. */
export type Entry = { owes: string; to: string; amount: number; date: string; expense?: Expense; transfer?: Transfer };

export function ledger(expenses: Expense[], transfers: Transfer[], company?: string): Entry[] {
  const spent = expenses.flatMap((expense): Entry[] => {
    const to = expense.paid_by, date = expense.spent_on, shares = sharesOf(expense);
    if (shares.length) return shares.filter((s) => s.id !== to).map((s) => ({ owes: s.id, to, amount: s.amount, date, expense }));
    // A person who pays for the company is owed by the company's account, once we know which one that is.
    return company && to !== company ? [{ owes: company, to, amount: expense.amount, date, expense }] : [];
  });
  // Money received has to come back, or pays off what the sender owed. Both are the same sum.
  const moved = transfers.filter((t) => !t.to_keep).map((transfer): Entry => ({ owes: transfer.to_id, to: transfer.from_id, amount: transfer.amount, date: transfer.moved_on, transfer }));
  return [...spent, ...moved].sort((a, b) => b.date.localeCompare(a.date));
}

/** What is left between two people. `sum` is 0 when they are settled. In `entries`, a minus amount makes the debt smaller. */
export type Pair = { owes: string; to: string; sum: number; entries: (Entry & { signed: number })[] };

export function pairs(entries: Entry[]): Pair[] {
  const groups = new Map<string, Entry[]>();
  for (const e of entries) {
    const key = [e.owes, e.to].sort().join();
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  return [...groups].map(([key, list]) => {
    let [owes, to] = key.split(",");
    let sum = list.reduce((n, e) => n + (e.owes === owes ? 1 : -1) * paise(e.amount), 0);
    if (sum < 0) { [owes, to] = [to, owes]; sum = -sum; }
    return { owes, to, sum: sum / 100, entries: list.map((e) => ({ ...e, signed: e.owes === owes ? e.amount : -e.amount })) };
  }).sort((a, b) => b.sum - a.sum);
}
