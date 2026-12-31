import { addMonths, longDate, shiftDays } from "./letter.ts";
import { rupees } from "./expenses.ts";

export const KINDS = { domain: "Domain", hosting: "Hosting", ssl: "SSL certificate", maintenance: "Maintenance", subscription: "Subscription", other: "Other" };
export type RenewalKind = keyof typeof KINDS;
/** One time it was renewed. `day` is there so that it can be undone exactly. */
export type Past = { due_on: string; day: number; on: string; cost: number | null; price: number | null };
export type Renewal = {
  id: string; rev: number;
  kind: RenewalKind; name: string;
  own: boolean; // the company's own, not a client's
  project_id: string | null; client_name: string; client_phone: string; // the name and phone stay if the project is deleted
  provider: string; notes: string;
  every: number; // months
  day: number; // day of the month it falls on, so 31 January goes to 28 February and then back to 31 March
  due_on: string; // yyyy-mm-dd
  auto: boolean; // the provider takes the money by itself
  price: number | null; // what the client pays us each time
  cost: number | null; // what we pay each time
  status: "active" | "stopped";
  history: Past[]; // newest first
};

export const EVERY: [number, string][] = [[1, "Month"], [3, "3 months"], [6, "6 months"], [12, "Year"], [24, "2 years"], [36, "3 years"], [60, "5 years"]];
export const span = (every: number) => (every === 1 ? "1 month" : every % 12 ? `${every} months` : every === 12 ? "1 year" : `${every / 12} years`);
export const SOON = 30;

const paise = (n: number | null) => Math.round((n ?? 0) * 100);
export const daysTo = (date: string, today: string) => Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
export const active = (list: Renewal[]) => list.filter((r) => r.status === "active").sort((a, b) => a.due_on.localeCompare(b.due_on) || a.name.localeCompare(b.name));
/** Late, or due in the next 30 days. */
export const soon = (list: Renewal[], today: string) => active(list).filter((r) => daysTo(r.due_on, today) <= SOON);

/** The date after this one. When some were missed, it goes on to the first one after today. */
export function nextDue(r: Pick<Renewal, "due_on" | "every" | "day">, today: string): string {
  const first = `${r.due_on.slice(0, 8)}01`;
  for (let n = r.every; ; n += r.every) {
    const month = addMonths(first, n), last = Number(shiftDays(addMonths(month, 1), -1).slice(8));
    const date = month.slice(0, 8) + String(Math.min(r.day, last)).padStart(2, "0");
    if (date > today) return date;
  }
}

export const GROUPS = { late: "Late", soon: "In the next 30 days", next: "In the next 3 months", later: "Later", stopped: "Stopped" };
export function groupOf(r: Renewal, today: string): keyof typeof GROUPS {
  const n = daysTo(r.due_on, today);
  return r.status === "stopped" ? "stopped" : n < 0 ? "late" : n <= SOON ? "soon" : n <= 91 ? "next" : "later";
}

/** Adds one of the two amounts, for as many months as asked. */
export const costFor = (list: Renewal[], field: "cost" | "price", months: number) => Math.round(active(list).reduce((s, r) => s + (paise(r[field]) * months) / r.every, 0)) / 100;
export const once = (list: Renewal[], field: "cost" | "price") => list.reduce((s, r) => s + paise(r[field]), 0) / 100;

/** "https://www.Example.com/page" becomes "example.com". Undefined when it is not a website name. */
export function hostName(text: string): string | undefined {
  const host = text.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/[/?#:].*$/, "").replace(/^www\./, "").replace(/\.$/, "");
  return host.length <= 253 && /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(host) ? host : undefined;
}

/** What is wrong with the form, in plain words. */
export function renewalProblem(r: Pick<Renewal, "kind" | "name" | "own" | "client_name" | "due_on">): string | undefined {
  if (!r.own && !r.client_name.trim()) return "Choose the client, or type the client’s name";
  if (!r.name.trim()) return r.kind === "domain" ? "Type the domain name, like example.com" : "Write what it is";
  if (r.kind === "domain" && !hostName(r.name)) return "The domain should look like example.com";
  if (!r.due_on) return "Choose the date it is due";
}

/** The words before the name: "domain example.com", "maintenance of Clinic app". */
const thing = (r: Pick<Renewal, "kind" | "name">) => ({ domain: `domain ${r.name}`, hosting: `hosting of ${r.name}`, ssl: `SSL certificate of ${r.name}`, maintenance: `maintenance of ${r.name}`, subscription: `subscription of ${r.name}`, other: r.name })[r.kind];

/** The line on the invoice. The SAC code is the one the bills suggest for hosting and care. */
export function renewalItem(r: Renewal) {
  const t = thing(r), end = shiftDays(nextDue(r, r.due_on), -1);
  return { name: `${t[0].toUpperCase()}${t.slice(1)}`.slice(0, 120), details: `For ${longDate(r.due_on)} to ${longDate(end)}`, sac: "998315", qty: 1, unit: r.every === 1 ? "month" : r.every === 12 ? "year" : "", price: r.price ?? 0 };
}

export function clientMessage(r: Renewal, today: string): string {
  const late = r.due_on < today;
  return [`Hello ${r.client_name.trim()},`, `Your ${thing(r)} ${late ? "was" : "is"} due on ${longDate(r.due_on)}.`,
    r.price ? `The amount is ${rupees(r.price)} for ${span(r.every)}. Please confirm, so that we can continue it ${late ? "soon" : "on time"}.`
      : r.cost ? "We will take care of it."
      : `Please renew it${r.provider ? ` with ${r.provider}` : ""} ${late ? "as soon as possible" : "before this date"}, so that it does not stop.`,
    "Thank you,\nIntelloByte Tech Solutions"].join("\n\n");
}

const plain = (s: string) => s.replace(/\\/g, "\\\\").replace(/([,;])/g, "\\$1").replace(/\r?\n/g, "\\n");
/** Calendar lines may be at most 75 bytes, and go on in the next line after a space. */
function fold(line: string): string {
  const size = (s: string) => new TextEncoder().encode(s).length;
  let out = "", now = "";
  for (const c of line) {
    if (size(now + c) > 74) { out += `${now}\r\n `; now = ""; }
    now += c;
  }
  return out + now;
}

/** A calendar file with reminders at 9 in the morning. The phone's own calendar then rings, even when this app is closed. */
export function calendar(list: Renewal[], now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, ""), day = (d: string) => d.replaceAll("-", "");
  const events = active(list).flatMap((r) => {
    const title = `${KINDS[r.kind]} due: ${r.name}`;
    const text = [r.own ? "Our own" : `Client: ${r.client_name}`, r.provider && `Provider: ${r.provider}`, r.price && `Client pays us ${rupees(r.price)}`, r.cost && `We pay ${rupees(r.cost)}`].filter(Boolean).join("\n");
    // The last of the days up to the 29th, 30th or 31st that the month has.
    const last = r.day > 28 ? `;BYMONTHDAY=${Array.from({ length: r.day - 27 }, (_, i) => 28 + i).join(",")};BYSETPOS=-1` : "";
    return ["BEGIN:VEVENT", `UID:${r.id}@intellobyte-renewals`, `DTSTAMP:${stamp}`, `SEQUENCE:${r.rev}`, `DTSTART;VALUE=DATE:${day(r.due_on)}`, `DTEND;VALUE=DATE:${day(shiftDays(r.due_on, 1))}`,
      `RRULE:FREQ=MONTHLY;INTERVAL=${r.every}${last}`, `SUMMARY:${plain(title)}`, `DESCRIPTION:${plain(text)}`, "TRANSP:TRANSPARENT",
      // The day starts at midnight, so one day before at 9 is 15 hours before it.
      ...(r.every >= 6 ? [30, 7, 1] : [3, 1]).flatMap((n) => ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${plain(title)}`, `TRIGGER:-P${n > 1 ? `${n - 1}D` : ""}T15H`, "END:VALARM"]), "END:VEVENT"];
  });
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//IntelloByte//Renewals//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:IntelloByte renewals", ...events, "END:VCALENDAR", ""].map(fold).join("\r\n");
}
