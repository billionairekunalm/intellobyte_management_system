import assert from "node:assert/strict";
import test from "node:test";
import { calendar, clientMessage, costFor, groupOf, hostName, nextDue, once, renewalItem, renewalProblem, soon, type Renewal } from "./renewals.ts";

const base: Renewal = { id: "a", rev: 1, kind: "domain", name: "example.com", own: false, project_id: null, client_name: "Asha", client_phone: "", provider: "", notes: "", every: 12, day: 12, due_on: "2027-01-12", auto: false, price: 1500, cost: 900, status: "active", history: [] };
const make = (x: Partial<Renewal>) => ({ ...base, ...x });

test("the next date keeps its day of the month", () => {
  assert.equal(nextDue(base, "2026-12-31"), "2028-01-12"); // renewed early
  assert.equal(nextDue(base, "2027-02-01"), "2028-01-12"); // renewed late
  assert.equal(nextDue({ due_on: "2027-01-31", every: 1, day: 31 }, "2027-01-31"), "2027-02-28");
  assert.equal(nextDue({ due_on: "2027-02-28", every: 1, day: 31 }, "2027-02-28"), "2027-03-31");
  assert.equal(nextDue({ due_on: "2028-02-29", every: 12, day: 29 }, "2028-02-29"), "2029-02-28");
  assert.equal(nextDue({ due_on: "2026-08-05", every: 1, day: 5 }, "2026-12-31"), "2027-01-05"); // several missed
  assert.equal(nextDue({ due_on: "2026-12-05", every: 1, day: 5 }, "2027-01-05"), "2027-02-05");
});

test("groups and what is due soon", () => {
  const on = (due_on: string) => groupOf(make({ due_on }), "2026-12-31");
  assert.deepEqual(["2026-12-30", "2026-12-31", "2027-01-30", "2027-01-31", "2027-04-01", "2027-04-02"].map(on), ["late", "soon", "soon", "next", "next", "later"]);
  assert.equal(groupOf(make({ status: "stopped", due_on: "2020-01-01" }), "2026-12-31"), "stopped");
  assert.deepEqual(soon([make({ id: "z", due_on: "2027-01-20" }), make({ id: "y", due_on: "2026-12-01" }), make({ id: "x", status: "stopped", due_on: "2026-12-01" })], "2026-12-31").map((r) => r.id), ["y", "z"]);
});

test("money per month and per year adds up in paise", () => {
  const list = [make({ every: 1, cost: 1999.99, price: null }), make({ every: 12, cost: 1200, price: 6000 }), make({ every: 24, cost: 0.1, price: null }), make({ status: "stopped", cost: 5000 })];
  assert.equal(costFor(list, "cost", 12), 25199.93);
  assert.equal(costFor(list, "cost", 1), 2099.99);
  assert.equal(costFor(list, "price", 12), 6000);
  assert.equal(once([make({ cost: 0.1 }), make({ cost: 0.2 }), make({ cost: null })], "cost"), 0.3);
});

test("website names", () => {
  assert.equal(hostName(" https://www.Example.co.in/page?x=1 "), "example.co.in");
  for (const bad of ["", "localhost", "127.0.0.1", "10.0.0.1:80", "my shop", "a..com", "-a.com", "example", "user@host"]) assert.equal(hostName(bad), undefined, bad);
});

test("what is missing is said in plain words", () => {
  assert.equal(renewalProblem(base), undefined);
  assert.match(renewalProblem(make({ client_name: " " }))!, /client/);
  assert.equal(renewalProblem(make({ client_name: "", own: true })), undefined);
  assert.match(renewalProblem(make({ name: "my shop" }))!, /example\.com/);
  assert.match(renewalProblem(make({ due_on: "" }))!, /date/);
});

test("invoice line and message", () => {
  assert.deepEqual(renewalItem(base), { name: "Domain example.com", details: "For 12 January 2027 to 11 January 2028", sac: "998315", qty: 1, unit: "year", price: 1500 });
  assert.match(clientMessage(base, "2026-12-31"), /is due on 12 January 2027\.\n\nThe amount is ₹1,500 for 1 year/);
  assert.match(clientMessage(make({ price: null, cost: null, provider: "GoDaddy" }), "2027-02-01"), /was due .*\n\nPlease renew it with GoDaddy as soon as possible/s);
});

test("the calendar file", () => {
  const text = calendar([make({ name: "Büro, desk; और एक बहुत लंबा नाम जो एक पंक्ति में नहीं आता", kind: "other", day: 31, due_on: "2027-01-31" }), make({ id: "b", every: 1 }), make({ id: "c", status: "stopped" })], new Date("2026-12-31T10:00:00.123Z"));
  assert.equal(text.match(/BEGIN:VEVENT/g)!.length, 2);
  assert.ok(text.split("\r\n").every((l) => new TextEncoder().encode(l).length <= 75));
  assert.match(text, /DTSTAMP:20261231T100000Z/);
  assert.match(text, /RRULE:FREQ=MONTHLY;INTERVAL=12;BYMONTHDAY=28,29,30,31;BYSETPOS=-1/);
  assert.match(text.replaceAll("\r\n ", ""), /SUMMARY:Other due: Büro\\, desk\\; और एक बहुत लंबा नाम जो एक पंक्ति में नहीं आता\r\n/);
  assert.deepEqual(text.match(/TRIGGER:.*/g), ["TRIGGER:-P2DT15H", "TRIGGER:-PT15H", "TRIGGER:-P29DT15H", "TRIGGER:-P6DT15H", "TRIGGER:-PT15H"]);
});
