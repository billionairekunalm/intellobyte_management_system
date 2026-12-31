import type { Expense } from "./expenses.ts";
import { addMonths } from "./letter.ts";

export type Payment = { amount: number; due_on: string; paid_on: string | null }; // dates are yyyy-mm-dd, due_on may be ""
export const STATUS = { live: "Live", paused: "Paused", done: "Finished" };
export const PLANS = { full: "Full payment", parts: "Fixed instalments", open: "Whenever they pay" };
export type Project = {
  id: string; rev: number;
  name: string; handled_by: string; client_name: string; client_phone: string; link: string; notes: string;
  status: keyof typeof STATUS;
  amount: number;
  ends_on: string | null;
  finished_on: string | null;
  plan: keyof typeof PLANS;
  payments: Payment[]; // "full" has one entry, "parts" has them all, "open" has only what has been received
  accounts: string[];
};

const paise = (n: number) => Math.round(n * 100);
export const sum = (list: { amount: number }[]) => list.reduce((s, p) => s + paise(p.amount), 0) / 100;
export const received = (p: Pick<Project, "payments">) => sum(p.payments.filter((x) => x.paid_on));
export const pending = (p: Pick<Project, "amount" | "payments">) => (paise(p.amount) - paise(received(p))) / 100;

/** What was spent on a project, and what is left of the money received so far. */
export const costsOf = (id: string, expenses: Expense[]) => expenses.filter((e) => e.project_id === id);
export const profit = (p: Pick<Project, "payments">, costs: Expense[]) => (paise(received(p)) - paise(sum(costs))) / 100;
export const clientLabel = (p: Pick<Project, "name" | "client_name">) => (p.client_name ? `${p.client_name}, ${p.name}` : p.name);

/** Equal monthly parts in whole rupees. The last part takes what is left over. */
export function split(total: number, parts: number, first: string): Payment[] {
  const each = Math.floor(total / parts);
  return Array.from({ length: parts }, (_, i) => ({
    amount: i < parts - 1 ? each : (paise(total) - paise(each * (parts - 1))) / 100, due_on: addMonths(first, i), paid_on: null,
  }));
}

/** The payments to show. When the client pays whenever they can, the rest is one more entry without a date. */
export const schedule = (p: Pick<Project, "plan" | "amount" | "payments">): Payment[] =>
  p.plan === "open" && pending(p) > 0 ? [...p.payments, { amount: pending(p), due_on: "", paid_on: null }] : p.payments;

/** Every unpaid payment, soonest first. Ones without a date come last. */
export const unpaid = (projects: Project[]) =>
  projects.flatMap((project) => schedule(project).map((payment, index) => ({ project, payment, index })).filter((x) => !x.payment.paid_on))
    .sort((a, b) => (a.payment.due_on || "9999").localeCompare(b.payment.due_on || "9999"));

/** Money that should already have come. */
export const overdue = (p: Pick<Project, "payments">, today: string) => sum(p.payments.filter((x) => !x.paid_on && x.due_on && x.due_on < today));

/** Where a project stands on money. The page shows them in this order, so what needs a call is on top. */
export const GROUPS = { late: "Payment late", waiting: "Waiting for payment", paid: "Fully paid", none: "No amount added" };
export function groupOf(p: Pick<Project, "amount" | "payments">, today: string): keyof typeof GROUPS {
  return !p.amount ? "none" : overdue(p, today) ? "late" : pending(p) > 0 ? "waiting" : "paid";
}

export function daysAway(date: string, today: string): string {
  const n = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000), days = `${Math.abs(n)} day${Math.abs(n) === 1 ? "" : "s"}`;
  return n === 0 ? "today" : n > 0 ? `in ${days}` : `${days} late`;
}

/** Digits with the country code, for call and WhatsApp links. Ten digits means an Indian number. */
export function phoneDigits(phone: string): string | undefined {
  if (/[^\d\s()+.-]/.test(phone)) return;
  const d = phone.replace(/\D/g, "").replace(/^0+/, "");
  return d.length === 10 ? `91${d}` : d.length >= 11 && d.length <= 15 ? d : undefined;
}

/** A login belongs to a project when it was attached by hand, or when the same project name was typed in Vault. */
export const byName = (project: string, a: { project: string }) => !!project && a.project.trim().toLowerCase() === project.trim().toLowerCase();
export const loginsOf = <T extends { id: string; project: string }>(p: Pick<Project, "name" | "accounts">, list: T[]) =>
  list.filter((a) => p.accounts.includes(a.id) || byName(p.name, a));

/** Adds money that came in to a project's payments. An unpaid instalment of the same amount is marked paid; otherwise it is taken from the next ones. Undefined when it is more than what is left. */
export function addPayment(p: Pick<Project, "plan" | "amount" | "payments">, amount: number, date: string): Pick<Project, "plan" | "payments"> | undefined {
  if (paise(amount) > paise(pending(p))) return;
  const list = [...p.payments], same = list.findIndex((x) => !x.paid_on && paise(x.amount) === paise(amount));
  if (p.plan === "open") return { plan: p.plan, payments: [...list, { amount, due_on: "", paid_on: date }].sort((a, b) => a.paid_on!.localeCompare(b.paid_on!)) };
  if (same >= 0) { list[same] = { ...list[same], paid_on: date }; return { plan: p.plan, payments: list }; }
  let left = paise(amount);
  const out = list.flatMap((x): Payment[] => {
    if (x.paid_on || !left) return [x];
    const part = Math.min(left, paise(x.amount));
    left -= part;
    return [{ ...x, amount: part / 100, paid_on: date }, ...(part < paise(x.amount) ? [{ ...x, amount: (paise(x.amount) - part) / 100 }] : [])];
  });
  if (left) out.push({ amount: left / 100, due_on: "", paid_on: date });
  return { plan: out.length > 1 ? "parts" : p.plan, payments: out };
}
