export type Partner = { id: string; name: string };
export type Expense = {
  id: string;
  amount: number;
  spent_on: string; // yyyy-mm-dd
  reason: string;
  category: string;
  paid_by: string;
  personal_for: string | null; // a partner, or null for the company
  receipt: string | null;
};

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
  `₹${n.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;

/** Adds in whole paise, so 0.1 + 0.2 is exactly 0.3. */
export const total = (list: Expense[]) => list.reduce((sum, e) => sum + Math.round(e.amount * 100), 0) / 100;

export type Filters = {
  period: string; // "" for all time, "2026", "2026-12", or "custom"
  from: string;
  to: string;
  paidBy: string;
  spentFor: string; // "", "company", "personal" or a partner id
  category: string;
  query: string;
};

export function filterExpenses(list: Expense[], f: Filters): Expense[] {
  const q = f.query.trim().toLowerCase();
  return list.filter((e) =>
    (f.period === "custom" ? (!f.from || e.spent_on >= f.from) && (!f.to || e.spent_on <= f.to) : e.spent_on.startsWith(f.period)) &&
    (!f.paidBy || e.paid_by === f.paidBy) &&
    (!f.spentFor || (f.spentFor === "company" ? !e.personal_for : f.spentFor === "personal" ? !!e.personal_for : e.personal_for === f.spentFor)) &&
    (!f.category || e.category === f.category) &&
    (!q || `${e.reason} ${e.category} ${e.amount}`.toLowerCase().includes(q)));
}

/** Years and months to offer in the period filter, newest first. The current ones are always there. */
export function periods(list: Expense[], today: string) {
  const newest = (length: number) => [...new Set([today, ...list.map((e) => e.spent_on)].map((d) => d.slice(0, length)))].sort().reverse();
  return { months: newest(7), years: newest(4) };
}

export const monthName = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

export const NO_FILTERS: Filters = { period: "", from: "", to: "", paidBy: "", spentFor: "", category: "", query: "" };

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
