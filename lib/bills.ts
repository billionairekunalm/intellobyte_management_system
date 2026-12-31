import { rupees } from "./expenses.ts";
import { COMPANY, longDate } from "./letter.ts";

export type Kind = "quote" | "invoice" | "receipt";
export const KIND: Record<Kind, string> = { quote: "Quotation", invoice: "Invoice", receipt: "Receipt" };
export type Client = { name: string; person: string; phone: string; email: string; address: string; gstin: string; state: string };
export type Item = { name: string; details: string; sac: string; qty: number; unit: string; price: number };
/** add: GST goes on top of the prices. inside: the prices already contain it. */
export type Gst = { mode: "none" | "add" | "inside"; rate: number };
export type Discount = { kind: "percent" | "amount"; value: number };
export type Part = { label: string; percent: number };
export type Company = {
  name: string; address: string; phone: string; email: string; website: string; state: string; gstin: string; pan: string; cin: string;
  bank: string; account_name: string; account: string; ifsc: string; upi: string; signer: string; stamp: boolean;
  quote_terms: string; invoice_terms: string; first_invoice: string;
};
/** Everything printed on it, kept as it was, so an old bill never changes when the company's details do. */
export type BillData = {
  company: Company; client: Client; title: string; items: Item[]; discount: Discount; gst: Gst;
  until: string; // valid until for a quotation, pay by for an invoice; may be ""
  intro: string; timeline: string; excluded: string; terms: string; parts: Part[];
  against?: string; // the number of the quotation or invoice it was made from
  part?: number; // which entry of the quotation's payment plan this invoice bills
  renewal?: { id: string; due_on: string }; // the renewal this invoice is for
  paid?: { amount: number; tds: number; how: string; reference: string; left?: number };
};
export type Bill = { id: string; rev: number; kind: Kind; number: string; issued_on: string; status: "open" | "accepted" | "declined" | "cancelled"; project_id: string | null; parent_id: string | null; total: number; data: BillData };
export type Service = { id?: string; name: string; details: string; unit: string; price: number | null; sac: string };

/* ---------- money, always in whole paise ---------- */

const paise = (n: number) => Math.round(n * 100 + (n < 0 ? -1e-6 : 1e-6));
export const amountOf = (i: Pick<Item, "qty" | "price">) => paise(i.qty * i.price) / 100;

/** Splits an amount into its value before tax and the tax. Inside one state GST is half CGST and half SGST, otherwise it is all IGST. */
export function taxOf(amount: number, gst: Gst, sameState: boolean) {
  const gross = paise(amount), rate = gst.mode === "none" ? 0 : gst.rate;
  const base = gst.mode === "inside" ? gross / (1 + rate / 100) : gross;
  const half = sameState ? Math.round((base * rate) / 200) : 0, igst = sameState ? 0 : Math.round((base * rate) / 100), tax = half * 2 + igst;
  // With the tax inside, the paise lost in rounding go to the value, so the parts still add up to the price.
  const taxable = gst.mode === "inside" ? gross - tax : gross;
  return { taxable: taxable / 100, cgst: half / 100, sgst: half / 100, igst: igst / 100, tax: tax / 100, sum: (taxable + tax) / 100 };
}

export const sameState = (d: Pick<BillData, "company" | "client">) => !d.client.state || d.client.state === d.company.state;

export function calc(d: Pick<BillData, "items" | "discount" | "gst" | "company" | "client">) {
  const subtotal = d.items.reduce((s, i) => s + paise(amountOf(i)), 0);
  const discount = Math.min(subtotal, d.discount.kind === "percent" ? Math.round((subtotal * d.discount.value) / 100) : paise(d.discount.value));
  const t = taxOf((subtotal - discount) / 100, d.gst, sameState(d));
  const total = Math.round(t.sum + 1e-6); // to the nearest rupee
  return { subtotal: subtotal / 100, discount: discount / 100, ...t, roundOff: (total * 100 - paise(t.sum)) / 100, total };
}

/** The money of each part of a payment plan. The last part takes what rounding left over. */
export function planAmounts(total: number, parts: Part[]): number[] {
  const list = parts.map((p) => Math.round((total * p.percent) / 100));
  if (list.length) list[list.length - 1] = paise(total - list.slice(0, -1).reduce((a, b) => a + b, 0)) / 100;
  return list;
}
export const planSum = (parts: Part[]) => parts.reduce((s, p) => s + paise(p.percent), 0) / 100;

/** One line for one part of a quotation, like "Advance (40%)", at its price before GST. */
export function partItem(quote: Bill, index: number): Item {
  const c = calc(quote.data), p = quote.data.parts[index];
  return {
    name: `${p.label} (${p.percent}%)`, details: `Part ${index + 1} of ${quote.data.parts.length} for quotation ${quote.number}\n${quote.data.items.map((i) => i.name).join("\n")}`,
    sac: quote.data.items[0].sac, qty: 1, unit: "", price: planAmounts(paise(c.subtotal - c.discount) / 100, quote.data.parts)[index],
  };
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
function spell(n: number): string {
  for (const [size, name] of [[1e7, "Crore"], [1e5, "Lakh"], [1e3, "Thousand"], [100, "Hundred"]] as const)
    if (n >= size) return [spell(Math.floor(n / size)), name, spell(n % size)].filter(Boolean).join(" ");
  return n < 20 ? ONES[n] : [TENS[Math.floor(n / 10)], ONES[n % 10]].filter(Boolean).join(" ");
}
export function inWords(amount: number): string {
  const p = paise(amount), r = Math.floor(p / 100), rest = p % 100;
  return `Rupees ${spell(r) || "Zero"}${rest ? ` and ${spell(rest)} Paise` : ""} Only`;
}

/* ---------- where a bill stands ---------- */

export const receiptsOf = (b: Bill, all: Bill[]) => all.filter((r) => r.kind === "receipt" && r.parent_id === b.id && r.status !== "cancelled");
/** Tax the client cut and paid to the government for us counts as paid. */
export const settles = (r: Bill) => (r.data.paid ? paise(r.data.paid.amount + r.data.paid.tds) / 100 : 0);
export const leftOf = (b: Bill, all: Bill[]) => (b.kind !== "invoice" || b.status === "cancelled" ? 0 : Math.max(0, paise(b.total) - receiptsOf(b, all).reduce((s, r) => s + paise(settles(r)), 0)) / 100);

export type Standing = { text: string; tone: "good" | "wait" | "bad" | "off" };
export function standing(b: Bill, all: Bill[], today: string): Standing {
  if (b.status === "cancelled") return { text: "Cancelled", tone: "off" };
  if (b.kind === "receipt") return { text: "Received", tone: "good" };
  const past = !!b.data.until && b.data.until < today;
  if (b.kind === "quote") return b.status === "accepted" ? { text: "Accepted", tone: "good" } : b.status === "declined" ? { text: "Said no", tone: "off" } : past ? { text: "Expired", tone: "bad" } : { text: "Waiting", tone: "wait" };
  const left = leftOf(b, all);
  return !left ? { text: "Paid", tone: "good" } : past ? { text: "Late", tone: "bad" } : left < b.total ? { text: "Part paid", tone: "wait" } : { text: "Not paid", tone: "wait" };
}

/* ---------- GST details ---------- */

export const STATES: Record<string, string> = {
  "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh", "05": "Uttarakhand", "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh",
  "10": "Bihar", "11": "Sikkim", "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur", "15": "Mizoram", "16": "Tripura", "17": "Meghalaya", "18": "Assam", "19": "West Bengal",
  "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat", "26": "Dadra and Nagar Haveli and Daman and Diu", "27": "Maharashtra", "29": "Karnataka",
  "30": "Goa", "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry", "35": "Andaman and Nicobar Islands", "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh",
};
const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
/** The last character of a GST number is worked out from the others, so most typing mistakes are caught. */
export function validGstin(value: string): boolean {
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[\dA-Z]$/.test(value) || !STATES[value.slice(0, 2)]) return false;
  const sum = [...value.slice(0, 14)].reduce((s, c, i) => { const n = DIGITS.indexOf(c) * (i % 2 ? 2 : 1); return s + Math.floor(n / 36) + (n % 36); }, 0);
  return DIGITS[(36 - (sum % 36)) % 36] === value[14];
}

/* ---------- what the form starts with ---------- */

export const UNITS = ["project", "page", "screen", "hour", "day", "month", "year", "user", "piece"];
export const HOW = ["UPI", "Bank transfer", "Cash", "Cheque", "Card"];

const S = (group: string, sac: string, list: [string, string, string?][]) => list.map(([name, details, unit = "project"]) => ({ group, name, details, unit, sac, price: null }));
/** Suggestions only, without prices. Saving a service with the same name replaces it. */
export const SERVICES: (Service & { group: string })[] = [
  ...S("Websites and apps", "998314", [
    ["Business website", "Design and development\nWorks on phones, tablets and computers\nContact form and WhatsApp button\nBasic SEO setup"],
    ["Landing page", "One page made to bring enquiries\nWorks on phones and computers\nEnquiry form"],
    ["Online store", "Product pages, cart and checkout\nOnline payments\nOrder management panel"],
    ["Web application", "Custom web software for your work\nSecure login and user roles\nAdmin panel"],
    ["Mobile app", "Android and iPhone app\nLogin, notifications and admin panel\nPublishing on the app stores"],
    ["Custom management software", "Software made for your own process\nReports and exports\nUser roles and access"],
    ["UI and UX design", "User flow and wireframes\nFinal screens for phone and computer\nClickable prototype"],
    ["Website redesign", "New design for your current website\nContent moved to the new site"],
    ["Extra page", "Design and development of one more page", "page"],
    ["Development hours", "Development work charged by the hour", "hour"],
  ]),
  ...S("AI and connections", "998314", [
    ["AI chatbot", "Answers customer questions from your own information\nWorks on your website or WhatsApp"],
    ["AI automation", "Automates repeated work with AI\nConnected to the tools you already use"],
    ["Payment gateway setup", "Online payments connected and tested"],
    ["API integration", "Connects your software with another service"],
    ["Database and data transfer", "Database design\nOld data moved and checked"],
  ]),
  ...S("Electronics", "998314", [
    ["PCB design", "Schematic and board layout\nFiles ready for manufacturing"],
    ["IoT device prototype", "Working prototype with sensors and app connection"],
    ["Firmware development", "Program for the device's controller, tested on the board"],
  ]),
  ...S("Hosting and care", "998315", [
    ["Domain name", "Registration or renewal for one year", "year"],
    ["Hosting and SSL", "Hosting, SSL certificate and backups", "year"],
    ["Business email setup", "Email addresses on your own domain", "user"],
    ["Cloud setup and deployment", "Servers set up, secured and made live"],
  ]),
  ...S("Hosting and care", "998313", [
    ["Yearly maintenance (AMC)", "Updates, backups and bug fixes\nSupport by phone and email", "year"],
    ["Monthly support", "Small changes and support", "month"],
    ["Technical consulting", "Advice and planning for your software", "hour"],
    ["Testing and security check", "Testing on phones and computers\nReport with fixes"],
  ]),
  ...S("Marketing and brand", "998361", [
    ["SEO", "Keyword research and page improvements\nMonthly report", "month"],
    ["Social media management", "Posts, captions and scheduling\nMonthly report", "month"],
    ["Online ads management", "Setting up and running ads. The ad budget is separate.", "month"],
  ]),
  ...S("Marketing and brand", "998391", [
    ["Logo and brand kit", "Logo, colours and fonts\nFiles for print and web"],
    ["Graphic design", "Posters, brochures or social media designs", "piece"],
  ]),
  ...S("Training", "999293", [["Training", "Hands-on training for your team", "day"]]),
];
export const mergeServices = (own: Service[]): (Service & { group: string })[] => {
  const same = (a: Service, b: Service) => a.name.trim().toLowerCase() === b.name.trim().toLowerCase();
  return [...own.map((s) => ({ ...s, group: "Your services" })), ...SERVICES.filter((s) => !own.some((o) => same(o, s)))];
};

export const PLANS: { name: string; parts: Part[] }[] = [
  { name: "Full after delivery", parts: [] },
  { name: "50 and 50", parts: [{ label: "Advance to start", percent: 50 }, { label: "On final delivery", percent: 50 }] },
  { name: "40, 30 and 30", parts: [{ label: "Advance to start", percent: 40 }, { label: "After design approval", percent: 30 }, { label: "On final delivery", percent: 30 }] },
  { name: "Full in advance", parts: [{ label: "Advance to start", percent: 100 }] },
];

export const NO_COMPANY: Company = {
  name: COMPANY, address: "", phone: "", email: "", website: "", state: "27", gstin: "", pan: "", cin: "", bank: "", account_name: "", account: "", ifsc: "", upi: "", signer: "", stamp: true, first_invoice: "",
  quote_terms: "This price covers only the work listed above. We quote separately for anything extra before we start it.\nWork starts after the first payment, and once you have sent the content and access we need.\nThe end date can move if content or approvals come late.\nDomain, hosting, paid tools and other companies' charges are included only when they are listed above.\nThe finished work becomes yours after full payment.",
  invoice_terms: "Please write the invoice number with your payment.",
};
export const NO_CLIENT: Client = { name: "", person: "", phone: "", email: "", address: "", gstin: "", state: "" };
export const newItem = (s?: Service): Item => ({ name: s?.name ?? "", details: s?.details ?? "", sac: s?.sac ?? "998314", qty: 1, unit: s?.unit ?? "project", price: s?.price ?? 0 });

/** What still has to be fixed before it can be saved, or undefined. */
export function billProblem(kind: Kind, d: BillData): string | undefined {
  if (!d.client.name.trim()) return "Enter the client's name";
  if (d.client.gstin && !validGstin(d.client.gstin)) return "The client's GST number is not right. Check it, or leave it empty";
  if (!d.items.length) return "Add at least one service";
  const n = d.items.findIndex((i) => !i.name.trim() || !(i.qty > 0) || !(i.price >= 0));
  if (n >= 0) return !d.items[n].name.trim() ? `Write the name of service ${n + 1}` : `Check the quantity and price of ${d.items[n].name}`;
  const long = d.items.find((i) => i.details.split("\n").length > 25);
  if (long) return `Use fewer lines for ${long.name}. The most is 25`;
  if (d.discount.kind === "percent" && d.discount.value > 100) return "The discount cannot be more than 100%";
  if (d.gst.mode !== "none") {
    if (!(d.gst.rate > 0 && d.gst.rate <= 100)) return "Enter the GST rate, like 18";
    if (kind === "invoice" && !d.company.gstin) return "Add your own GST number in Company details first, or choose No GST";
    if (!d.client.state) return "Choose the client's state. GST depends on it";
  }
  if (!calc(d).total) return "The total is ₹0. Enter a price";
  if (d.parts.length && planSum(d.parts) !== 100) return `The payment plan adds up to ${planSum(d.parts)}%. It must be 100%`;
  if (d.parts.some((p) => !p.label.trim() || !(p.percent > 0))) return "Each part of the payment plan needs a name and a percent";
}

/* ---------- sending ---------- */

const safe = (s: string) => s.trim().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");
export const billFile = (b: Bill) => `${KIND[b.kind]}_${safe(b.number)}_${safe(b.data.client.name) || "Client"}.pdf`;
export const upiLink = (b: Pick<Bill, "number" | "total">, c: Company) =>
  `upi://pay?${Object.entries({ pa: c.upi, pn: c.account_name || c.name, am: b.total.toFixed(2), cu: "INR", tn: b.number.replaceAll("/", "-") }).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")}`;

export function billMessage(b: Bill, left = b.total): string {
  const { client, company, until, title } = b.data, about = title ? ` for ${title}` : "";
  const line = b.kind === "quote" ? `Please find attached our quotation ${b.number}${about}. The total is ${rupees(b.total)}.${until ? ` This price is valid until ${longDate(until)}.` : ""}`
    : b.kind === "invoice" ? `Please find attached invoice ${b.number}${about}. ${left < b.total ? `${rupees(left)} is still to be paid.` : `The amount is ${rupees(b.total)}.`}${until && left ? ` Please pay by ${longDate(until)}.` : ""}`
    : `Thank you. We have received ${rupees(b.total)}${about}. Please find attached receipt ${b.number}.`;
  return `Dear ${client.person || client.name},\n\n${line}\n\nRegards,\n${company.name}`;
}
