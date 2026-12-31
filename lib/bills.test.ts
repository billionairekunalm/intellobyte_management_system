import { test } from "node:test";
import assert from "node:assert/strict";
import { billProblem, calc, inWords, leftOf, mergeServices, newItem, NO_CLIENT, NO_COMPANY, partItem, planAmounts, SERVICES, standing, taxOf, upiLink, validGstin, type Bill, type BillData } from "./bills.ts";
import { addPayment, pending } from "./projects.ts";

const data = (d: Partial<BillData> = {}): BillData => ({
  company: NO_COMPANY, client: { ...NO_CLIENT, name: "Asha", state: "27" }, title: "", items: [{ ...newItem(), name: "Site", price: 50000 }], discount: { kind: "amount", value: 0 }, gst: { mode: "none", rate: 18 },
  until: "", intro: "", timeline: "", excluded: "", terms: "", parts: [], ...d,
});
const bill = (b: Partial<Bill>): Bill => ({ id: "a", rev: 1, kind: "invoice", number: "INV/26-27/001", issued_on: "2026-12-01", status: "open", project_id: null, parent_id: null, total: 59000, data: data(), ...b });

test("GST on top, inside the price, or none", () => {
  const add = calc(data({ gst: { mode: "add", rate: 18 } }));
  assert.deepEqual([add.taxable, add.cgst, add.sgst, add.igst, add.total], [50000, 4500, 4500, 0, 59000]);
  const other = calc(data({ gst: { mode: "add", rate: 18 }, client: { ...NO_CLIENT, state: "29" } }));
  assert.deepEqual([other.cgst, other.sgst, other.igst, other.total], [0, 0, 9000, 59000]);
  const inside = calc(data({ gst: { mode: "inside", rate: 18 } }));
  assert.deepEqual([inside.taxable, inside.tax, inside.total], [42372.88, 7627.12, 50000]);
  assert.deepEqual([calc(data()).tax, calc(data()).total], [0, 50000]);
});

test("the parts of a price always add up", () => {
  for (let p = 1; p < 20000; p += 7) for (const same of [true, false]) for (const mode of ["add", "inside"] as const) {
    const t = taxOf(p / 100, { mode, rate: 18 }, same), c = (n: number) => Math.round(n * 100);
    assert.equal(c(t.taxable) + c(t.cgst) + c(t.sgst) + c(t.igst), c(t.sum));
    if (mode === "inside") assert.equal(c(t.sum), p);
  }
});

test("quantity, discount and rounding", () => {
  const c = calc(data({ items: [{ ...newItem(), name: "Hours", qty: 2.5, price: 333.33 }, { ...newItem(), name: "Page", qty: 3, price: 999.99 }], discount: { kind: "percent", value: 10 }, gst: { mode: "add", rate: 18 } }));
  assert.deepEqual([c.subtotal, c.discount, c.taxable, c.cgst, c.total, c.roundOff], [3833.3, 383.33, 3449.97, 310.5, 4071, 0.03]);
  assert.equal(calc(data({ discount: { kind: "amount", value: 90000 } })).total, 0);
});

test("payment plan", () => {
  const parts = [{ label: "A", percent: 40 }, { label: "B", percent: 30 }, { label: "C", percent: 30 }];
  assert.deepEqual(planAmounts(59999, parts), [24000, 18000, 17999]);
  const quote = bill({ kind: "quote", number: "QT/26-27/001", data: data({ parts, discount: { kind: "amount", value: 1 }, gst: { mode: "add", rate: 18 } }) });
  assert.deepEqual([0, 1, 2].map((i) => partItem(quote, i).price), [20000, 15000, 14999]);
  assert.match(billProblem("quote", data({ parts: parts.slice(1) }))!, /60%/);
});

test("amount in words", () => {
  assert.equal(inWords(59000), "Rupees Fifty Nine Thousand Only");
  assert.equal(inWords(12345678.5), "Rupees One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight and Fifty Paise Only");
  assert.equal(inWords(100), "Rupees One Hundred Only");
});

test("GST numbers", () => {
  assert.ok(validGstin("27AAPFU0939F1ZV"));
  for (const bad of ["27AAPFU0939F1ZW", "28AAPFU0939F1ZV", "27AAPFU0939F1Z", "27aapfu0939f1zv", "99AAPFU0939F1ZV"]) assert.ok(!validGstin(bad), bad);
  assert.match(billProblem("invoice", data({ gst: { mode: "add", rate: 18 } }))!, /own GST number/);
  assert.equal(billProblem("quote", data({ gst: { mode: "add", rate: 18 } })), undefined);
});

test("what is left on an invoice", () => {
  const inv = bill({ data: data({ until: "2026-12-20" }) }), got = (amount: number, tds: number, status: Bill["status"] = "open") => bill({ id: "r", kind: "receipt", parent_id: "a", status, total: amount, data: data({ paid: { amount, tds, how: "UPI", reference: "" } }) });
  assert.equal(leftOf(inv, []), 59000);
  assert.equal(leftOf(inv, [got(54000, 5000)]), 0);
  assert.equal(leftOf(inv, [got(9000, 0), got(50000, 0, "cancelled")]), 50000);
  assert.deepEqual([standing(inv, [], "2026-12-21").text, standing(inv, [], "2026-12-20").text, standing(inv, [got(1, 0)], "2026-12-01").text, standing(inv, [got(59000, 0)], "2027-12-01").text], ["Late", "Not paid", "Part paid", "Paid"]);
});

test("money goes into the project's payments", () => {
  const P = (amount: number, due_on: string, paid_on: string | null = null) => ({ amount, due_on, paid_on });
  const p = { plan: "parts" as const, amount: 60000, payments: [P(20000, "2026-11-01", "2026-11-01"), P(20000, "2026-12-01"), P(20000, "2027-01-01")] };
  assert.deepEqual(addPayment(p, 20000, "2026-12-02")!.payments[1], P(20000, "2026-12-01", "2026-12-02"));
  const more = addPayment(p, 25000, "2026-12-02")!;
  assert.deepEqual(more.payments.slice(1), [P(20000, "2026-12-01", "2026-12-02"), P(5000, "2027-01-01", "2026-12-02"), P(15000, "2027-01-01")]);
  assert.equal(pending({ amount: 60000, payments: more.payments }), 15000);
  assert.equal(addPayment(p, 40001, "2026-12-02"), undefined);
  assert.deepEqual(addPayment({ plan: "full", amount: 100, payments: [P(100, "")] }, 40, "2026-12-02"), { plan: "parts", payments: [P(40, "", "2026-12-02"), P(60, "")] });
  assert.deepEqual(addPayment({ plan: "open", amount: 100, payments: [] }, 40, "2026-12-02"), { plan: "open", payments: [P(40, "", "2026-12-02")] });
});

test("own services replace the suggestions, and the UPI link is complete", () => {
  const list = mergeServices([{ name: "seo ", details: "", unit: "month", price: 9000, sac: "" }]);
  assert.equal(list.length, SERVICES.length);
  assert.equal(list[0].price, 9000);
  assert.equal(upiLink(bill({}), { ...NO_COMPANY, name: "A & B", upi: "a@okaxis" }), "upi://pay?pa=a%40okaxis&pn=A%20%26%20B&am=59000.00&cu=INR&tn=INV-26-27-001");
});
