export type Partner = { id: string; name: string; is_company: boolean };
export type Share = { id: string; amount: number };
export type Expense = {
  id: string;
  amount: number;
  spent_on: string; // yyyy-mm-dd
  reason: string;
  category: string;
  paid_by: string;
  personal_for: string | null; // one partner; null for the company or a split
  split: Share[]; // each person's part, or empty
  project_id: string | null; // the client's project this was a cost of; company expenses only
  receipt: string | null;
};

/** Money moved from one account to another. It is not spending. */
export type Transfer = { id: string; amount: number; moved_on: string; from_id: string; to_id: string; note: string; to_keep: boolean; receipt: string | null };

/** Who an expense was for, with each person's part. Empty means the company. */
export const sharesOf = (e: Expense): Share[] => (e.split.length ? e.split : e.personal_for ? [{ id: e.personal_for, amount: e.amount }] : []);

export const CATEGORIES = [
  "Software and subscriptions", "Hardware and components", "Office and rent", "Internet and phone", "Marketing",
  "Salary and stipend", "Travel", "Food", "Courier and delivery", "Taxes and fees", "Other",
];

/** "₹1,250.50" becomes 1250.5. Undefined when it is not a clear amount above zero. */
export function parseAmount(value: string): number | undefined {
  const hit = value.trim().match(/^(?:₹|rs\.?)?\s*((?:\d{1,8}|\d{1,3}(?:,\d{2,3})+)(?:\.\d{1,2})?)$/i);
  return Number(hit?.[1].replaceAll(",", "")) || undefined;
}

export const rupees = (n: number) =>
  `${n < 0 ? "−" : ""}₹${Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;

/** Adds in whole paise, so 0.1 + 0.2 is exactly 0.3. */
export const total = (list: { amount: number }[]) => list.reduce((sum, e) => sum + Math.round(e.amount * 100), 0) / 100;

export type Filters = {
  period: string; // "" for all time, "2026", "2026-12", or "custom"
  from: string;
  to: string;
  paidBy: string;
  spentFor: string; // "", "company", "personal" or a partner id
  category: string;
  project: string; // "", "any" or a project id
  query: string;
};

export function filterExpenses(list: Expense[], f: Filters): Expense[] {
  const q = f.query.trim().toLowerCase();
  return list.filter((e) =>
    (f.period === "custom" ? (!f.from || e.spent_on >= f.from) && (!f.to || e.spent_on <= f.to) : e.spent_on.startsWith(f.period)) &&
    (!f.paidBy || e.paid_by === f.paidBy) &&
    (!f.spentFor || (f.spentFor === "company" ? !sharesOf(e).length : f.spentFor === "personal" ? !!sharesOf(e).length : sharesOf(e).some((s) => s.id === f.spentFor))) &&
    (!f.category || e.category === f.category) &&
    (!f.project || (f.project === "any" ? !!e.project_id : e.project_id === f.project)) &&
    (!q || `${e.reason} ${e.category} ${e.amount}`.toLowerCase().includes(q)));
}

/** Years and months to offer in the period filter, newest first. The current ones are always there. */
export function periods(list: Expense[], today: string) {
  const newest = (length: number) => [...new Set([today, ...list.map((e) => e.spent_on)].map((d) => d.slice(0, length)))].sort().reverse();
  return { months: newest(7), years: newest(4) };
}

export const monthName = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

export const NO_FILTERS: Filters = { period: "", from: "", to: "", paidBy: "", spentFor: "", category: "", project: "", query: "" };

export const byCategory = (list: Expense[]) =>
  [...new Set(list.map((e) => e.category))].map((category) => ({ category, sum: total(list.filter((e) => e.category === category)) })).sort((a, b) => b.sum - a.sum);

export type Bar = { name: string; label: string; sum: number };

/** Chart columns: each day of a chosen month, each month of a chosen year, otherwise the 6 months up to the last expense. */
export function bars(list: Expense[], period: string, today: string): Bar[] {
  const sum = (start: string) => total(list.filter((e) => e.spent_on.startsWith(start)));
  if (/^\d{4}-\d{2}$/.test(period)) {
    const [y, m] = period.split("-").map(Number);
    return Array.from({ length: new Date(Date.UTC(y, m, 0)).getUTCDate() }, (_, i) => {
      const day = i + 1;
      return { name: `${day} ${monthName(period)}`, label: day === 1 || day % 5 === 0 ? String(day) : "", sum: sum(`${period}-${String(day).padStart(2, "0")}`) };
    });
  }
  const year = /^\d{4}$/.test(period);
  const last = year ? `${period}-12` : (period === "custom" && list.length ? list.map((e) => e.spent_on).sort().at(-1)! : today).slice(0, 7);
  const [y, m] = last.split("-").map(Number), n = year ? 12 : 6;
  return Array.from({ length: n }, (_, i) => {
    const month = new Date(Date.UTC(y, m - n + i, 1)).toISOString().slice(0, 7);
    return { name: monthName(month), label: monthName(month).slice(0, 3), sum: sum(month) };
  });
}
