import { test } from "node:test";
import assert from "node:assert/strict";
import type { Expense } from "./expenses.ts";
import { clientLabel, costsOf, profit, daysAway, loginsOf, pending, phoneDigits, groupOf, overdue, received, schedule, split, sum, unpaid, type Project } from "./projects.ts";

const project = (p: Partial<Project>): Project =>
  ({ id: "", rev: 1, name: "", handled_by: "", finished_on: null, plan: "parts", client_name: "", client_phone: "", link: "", notes: "", status: "live", amount: 0, ends_on: null, payments: [], accounts: [], ...p });

test("instalments always add up to the total", () => {
  for (const [total, n] of [[50000, 3], [100.1, 2], [99999.99, 6], [5, 4]] as const) {
    const parts = split(total, n, "2026-11-30");
    assert.equal(parts.length, n);
    assert.equal(sum(parts), total);
  }
  assert.deepEqual(split(50000, 3, "2027-01-31").map((p) => [p.amount, p.due_on]), [[16666, "2027-01-31"], [16666, "2027-02-28"], [16668, "2027-03-31"]]);
});

test("money received, left and next to come", () => {
  const a = project({ name: "A", amount: 300.3, payments: [{ amount: 100.1, due_on: "2026-12-01", paid_on: "2026-12-02" }, { amount: 200.2, due_on: "2027-02-01", paid_on: null }] });
  const b = project({ name: "B", amount: 50, payments: [{ amount: 20, due_on: "", paid_on: null }, { amount: 30, due_on: "2026-12-20", paid_on: null }] });
  assert.equal(received(a), 100.1);
  assert.equal(pending(a), 200.2);
  assert.deepEqual(unpaid([a, b]).map((x) => [x.project.name, x.index]), [["B", 1], ["A", 1], ["B", 0]]);
});

test("a client who pays whenever they can", () => {
  const p = project({ name: "C", plan: "open", amount: 1000, payments: [{ amount: 250.5, due_on: "", paid_on: "2026-12-01" }] });
  assert.equal(pending(p), 749.5);
  assert.deepEqual(schedule(p).map((x) => [x.amount, x.paid_on]), [[250.5, "2026-12-01"], [749.5, null]]);
  assert.deepEqual(unpaid([p]).map((x) => x.payment.amount), [749.5]);
  assert.equal(schedule({ ...p, amount: 250.5 }).length, 1); // all received, nothing left to show
});

test("projects are grouped by where the money stands", () => {
  const pay = (due_on: string, paid_on: string | null = null) => ({ amount: 50, due_on, paid_on });
  const p = (amount: number, payments: ReturnType<typeof pay>[]) => project({ name: "G", amount, payments });
  const day = "2026-12-28";
  assert.equal(groupOf(p(100, [pay("2026-12-27"), pay("2027-01-27")]), day), "late");
  assert.equal(overdue(p(100, [pay("2026-12-26"), pay("2026-12-27")]), day), 100);
  assert.equal(groupOf(p(100, [pay("2026-12-01", "2026-12-20"), pay("2026-12-28")]), day), "waiting"); // due today is not late
  assert.equal(groupOf(p(100, []), day), "waiting"); // pays whenever they can
  assert.equal(groupOf(p(100, [pay("2026-12-01", "2026-12-01"), pay("", "2026-12-02")]), day), "paid");
  assert.equal(groupOf(p(0, []), day), "none");
});

test("days away", () => {
  assert.equal(daysAway("2026-12-28", "2026-12-28"), "today");
  assert.equal(daysAway("2027-01-01", "2026-12-31"), "in 1 day");
  assert.equal(daysAway("2026-12-20", "2026-12-28"), "8 days late");
});

test("phone numbers", () => {
  for (const s of ["98765 43210", "098765-43210", "+91 98765 43210"]) assert.equal(phoneDigits(s), "919876543210", s);
  assert.equal(phoneDigits("+44 20 7946 0958"), "442079460958");
  for (const s of ["", "12345", "call me", "98765432101234567"]) assert.equal(phoneDigits(s), undefined, s);
});

test("logins of a project", () => {
  const list = [{ id: "1", project: " clinic app " }, { id: "2", project: "" }, { id: "3", project: "Shop" }];
  assert.deepEqual(loginsOf({ name: "Clinic App", accounts: ["2", "gone"] }, list).map((a) => a.id), ["1", "2"]);
});

test("project costs", () => {
  const cost = (amount: number, project_id: string | null) => ({ amount, project_id }) as Expense;
  const all = [cost(1000.1, "a"), cost(500.2, "a"), cost(70, "b"), cost(9, null)];
  const p = project({ amount: 5000, payments: [{ amount: 2000, due_on: "", paid_on: "2026-12-01" }, { amount: 3000, due_on: "", paid_on: null }] });
  assert.equal(sum(costsOf("a", all)), 1500.3);
  assert.equal(profit(p, costsOf("a", all)), 499.7); // only money already received counts
  assert.equal(profit({ payments: [] }, costsOf("b", all)), -70);
  assert.deepEqual([clientLabel({ name: "Shop", client_name: "Meera" }), clientLabel({ name: "Shop", client_name: "" })], ["Meera, Shop", "Shop"]);
});
