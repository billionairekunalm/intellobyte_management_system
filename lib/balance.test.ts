import { test } from "node:test";
import assert from "node:assert/strict";
import { ledger, pairs, splitEqually } from "./balance.ts";
import { filterExpenses, NO_FILTERS, sharesOf, total, type Expense, type Transfer } from "./expenses.ts";

const [K, P, C] = ["kunal", "pranav", "company"];
const spend = (amount: number, paid_by: string, more: Partial<Expense> = {}): Expense => ({ id: "", amount, paid_by, spent_on: "2026-12-01", reason: "x", category: "Food", personal_for: null, split: [], project_id: null, receipt: null, ...more });
const move = (amount: number, from_id: string, to_id: string, more: Partial<Transfer> = {}): Transfer => ({ id: "", amount, from_id, to_id, moved_on: "2026-12-02", note: "", to_keep: false, receipt: null, ...more });
const left = (e: Expense[], t: Transfer[] = [], company?: string) => pairs(ledger(e, t, company)).map((p) => [p.owes, p.to, p.sum]);

test("equal parts always add up to the amount", () => {
  assert.deepEqual(splitEqually(1000, [K, P]).map((s) => s.amount), [500, 500]);
  assert.deepEqual(splitEqually(100, [K, P, C]).map((s) => s.amount), [33.34, 33.33, 33.33]);
  for (const n of [0.05, 99.99, 1234.56, 70000]) for (const ids of [[K, P], [K, P, C]]) assert.equal(Math.round(splitEqually(n, ids).reduce((s, x) => s + x.amount * 100, 0)), Math.round(n * 100));
});

test("who owes whom", () => {
  const dinner = spend(1000, K, { split: splitEqually(1000, [K, P]) });
  assert.deepEqual(left([dinner]), [[P, K, 500]]);
  assert.deepEqual(left([dinner, spend(300, P, { split: [{ id: K, amount: 200 }, { id: P, amount: 100 }] })]), [[P, K, 300]]);
  assert.deepEqual(left([spend(250, K, { personal_for: P })]), [[P, K, 250]]); // paid for the other person only
  assert.deepEqual(left([spend(250, K, { personal_for: K })]), []); // own money, own expense
  assert.deepEqual(left([dinner], [move(500, P, K)]), [[P, K, 0]].map(([a, b, n]) => [[a, b].sort()[0], [a, b].sort()[1], n])); // paid back
  assert.deepEqual(left([dinner], [move(700, P, K)]), [[K, P, 200]]); // gave too much, so it turns around
  assert.deepEqual(left([dinner], [move(3000, K, P)]), [[P, K, 3500]]); // lent more
  assert.deepEqual(left([], [move(3000, K, P, { to_keep: true })]), []); // a gift or salary
  const signs = pairs(ledger([dinner], [move(200, P, K)]))[0].entries.map((e) => e.signed);
  assert.deepEqual(signs, [-200, 500]); // newest first, and they add up to what is left
});

test("company money", () => {
  const taken = move(10000, C, K), bill = spend(4000, K);
  assert.deepEqual(left([bill], [taken], C), [[K, C, 6000]]); // still holds 6,000 of the company's money
  assert.deepEqual(left([bill], [], C), [[C, K, 4000]]); // paid from own pocket
  assert.deepEqual(left([bill], []), []); // the company's account is not chosen yet
  assert.deepEqual(left([spend(4000, C)], [], C), []); // the company paid for itself
  assert.deepEqual(left([], [taken, move(3000, K, P)], C), [[K, C, 10000], [P, K, 3000]]); // passed on: each step stays clear
  assert.deepEqual(left([spend(900, C, { split: splitEqually(900, [K, P]) })], [], C).length, 2); // both used company money
});

test("split expenses in the filters", () => {
  const list = [spend(1000, K, { split: splitEqually(1000, [K, P]) }), spend(50, K), spend(20, K, { personal_for: P })];
  const sum = (spentFor: string) => total(filterExpenses(list, { ...NO_FILTERS, spentFor }));
  assert.deepEqual([sum("company"), sum("personal"), sum(P), sum(K)], [50, 1020, 1020, 1000]);
  assert.deepEqual(sharesOf(list[2]), [{ id: P, amount: 20 }]);
});
