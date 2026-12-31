// Draws quotations, invoices and receipts. One layout feeds both the screen and the PDF, so they always match.
import { PDFDocument, rgb } from "pdf-lib";
import qrcode from "qrcode-generator";
import { amountOf, calc, inWords, KIND, planAmounts, sameState, STATES, taxOf, upiLink, type Bill } from "./bills.ts";
import { rupees } from "./expenses.ts";
import { embedFonts, longDate, type Fonts } from "./letter.ts";

/** x and y are in points from the top left corner of an A4 page. */
export type Mark =
  | { t: "text"; x: number; y: number; size: number; text: string; bold: boolean; color: string }
  | { t: "path"; d: string; x: number; y: number; scale: number; color: string }
  | { t: "stamp"; x: number; y: number; size: number };
export const A4 = { width: 595.28, height: 841.89 };

// The colours and shapes of the company letterhead.
const INK = "#120d26", SOFT = "#5d5870", LINE = "#e2dff0", PALE = "#f5f3ff", VIOLET = "#6d4aff", NAVY = "#1a3987", BLUE = "#2d4796", SKY = "#509fd6", RED = "#b3203a", WHITE = "#ffffff";
const LEFT = 42, RIGHT = A4.width - 42, WIDTH = RIGHT - LEFT, BOTTOM = 762;
const LOGO = [
  ["M0 75A77 77 0 0 1 77 0V75ZM0 165H77V324A250 250 0 0 0 283 570V648A327 327 0 0 1 0 324ZM333 0A327 327 0 0 1 371 648V570A250 250 0 0 0 333 75Z", INK],
  ["M167 0H244V187A160 160 0 1 1 167 324ZM327 242A82 82 0 1 0 327 406A82 82 0 1 0 327 242Z", VIOLET],
];
const TOP_WAVE = [["M0 0H595.28V62C530 30 430 17 310 17C190 17 90 24 0 10Z", SKY], ["M60 0H595.28V42C520 18 420 13 330 13C230 13 130 14 60 0Z", BLUE], ["M250 0H595.28V24C520 8 420 6 250 0Z", NAVY]];
const LOW_WAVE = [["M0 0C60 32 160 42 280 40C400 38 500 34 595.28 44V56H0Z", SKY], ["M0 24C60 40 160 45 270 44C400 42 500 50 595.28 52V56H0Z", BLUE], ["M0 42C80 50 200 50 330 56H0Z", NAVY]];

const box = (w: number, h: number, r: number) => `M${r} 0H${w - r}A${r} ${r} 0 0 1 ${w} ${r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${r}A${r} ${r} 0 0 1 0 ${h - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`;
const money = (n: number) => `₹${Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (d: string) => longDate(d).replace(/ (\w{3})\w* /, " $1 ");
const list = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);

function qrPath(text: string) {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  let d = "";
  const size = qr.getModuleCount();
  // Neighbours are drawn as one bar, so no thin white lines show between them.
  for (let r = 0; r < size; r++) for (let c = 0, n; c < size; c += n) {
    for (n = 1; c + n < size && qr.isDark(r, c + n) === qr.isDark(r, c); n++);
    if (qr.isDark(r, c)) d += `M${c} ${r}h${n}v1.02h${-n}z`;
  }
  return { d, size };
}

/** The pages of a bill. Throws a readable Error when a letter in it cannot be printed. */
export function billPages(b: Bill, fonts: Fonts): Mark[][] {
  const { data, kind } = b, { company, client } = data, off = b.status === "cancelled";
  const known = new Set(fonts.regular.getCharacterSet());
  const pages: Mark[][] = [];
  let page: Mark[], y = 0;

  const width = (s: string, size: number, bold = false) => (bold ? fonts.bold : fonts.regular).widthOfTextAtSize(s, size);
  const text = (s: string, x: number, at: number, size: number, o: { bold?: boolean; color?: string; right?: boolean; max?: number } = {}) => {
    const bad = [...new Set(s)].filter((c) => !known.has(c.codePointAt(0)!));
    if (bad.length) throw new Error(`These characters cannot be printed: ${bad.join(" ")}. Please use English letters.`);
    if (o.max) size = Math.min(size, (size * o.max) / Math.max(1, width(s, size, o.bold))); // shrinks a long name instead of running into the next column
    page.push({ t: "text", x: o.right ? x - width(s, size, o.bold) : x, y: at, size, text: s, bold: !!o.bold, color: o.color ?? INK });
  };
  const path = (d: string, x: number, at: number, color: string, scale = 1) => page.push({ t: "path", d, x, y: at, scale, color });
  const line = (at: number, x = LEFT, w = WIDTH, color = LINE) => path(`M0 0H${w}V.8H0Z`, x, at, color);

  function wrap(s: string, size: number, max: number, bold = false): string[] {
    const out: string[] = [];
    for (const row of s.split("\n")) {
      let now = "";
      for (let word of row.trim().split(/\s+/)) {
        while (width(word, size, bold) > max) { // a long link or number without spaces
          let n = word.length;
          while (n > 1 && width(word.slice(0, n), size, bold) > max) n--;
          if (now) { out.push(now); now = ""; }
          out.push(word.slice(0, n));
          word = word.slice(n);
        }
        if (now && width(`${now} ${word}`, size, bold) > max) { out.push(now); now = word; } else now = now ? `${now} ${word}` : word;
      }
      out.push(now);
    }
    return out;
  }

  function open() {
    page = [];
    pages.push(page);
    for (const [d, c] of TOP_WAVE) path(d, 0, 0, c);
    for (const [d, c] of LOW_WAVE) path(d, 0, A4.height - 56, c);
    const small = pages.length > 1, size = small ? 24 : 42;
    for (const [d, c] of LOGO) path(d, LEFT, 48, c, size / 654);
    const word = small ? 15 : 27, at = 48 + size / 2 + word * 0.36;
    text("Intello", LEFT + size + 8, at, word, { bold: true });
    text("Byte", LEFT + size + 8 + width("Intello", word, true), at, word, { bold: true, color: VIOLET });
    if (small) text(`${TITLE} ${b.number}`, RIGHT, at, 10, { bold: true, right: true, color: SOFT });
    y = small ? 98 : 112;
  }
  const room = (h: number) => { if (y + h > BOTTOM) { open(); return true; } };
  const heading = (s: string, next = 30) => { room(26 + next); y += 24; text(s, LEFT, y, 11.5, { bold: true, color: NAVY }); y += 7; };
  const bullets = (s: string, numbered = false) => list(s).forEach((l, i) => wrap(l, 9, WIDTH - 16).forEach((row, n) => {
    room(14);
    y += 13.5;
    if (!n) text(numbered ? `${i + 1}.` : "•", LEFT, y, 9, { bold: true, color: VIOLET });
    text(row, LEFT + 16, y, 9, { color: SOFT });
  }));

  const taxed = data.gst.mode !== "none", c = calc(data), same = sameState(data), paid = data.paid;
  const TITLE = kind === "invoice" && taxed ? "Tax invoice" : kind === "receipt" && taxed ? "Receipt voucher" : KIND[kind];

  open();
  text(TITLE, RIGHT, 79, 25, { bold: true, right: true, color: NAVY });
  if (off) { path(box(WIDTH, 26, 8), LEFT, y - 6, "#fde8ea"); text(`This ${KIND[kind].toLowerCase()} is cancelled.${kind === "invoice" ? " Please do not pay it." : ""}`, LEFT + 14, y + 11, 10.5, { bold: true, color: RED }); y += 32; }

  /* the facts, at a glance */
  const facts = [[`${kind === "quote" ? "Quotation" : KIND[kind]} number`, b.number], ["Date", day(b.issued_on)],
    ...(data.until ? [[kind === "quote" ? "Valid until" : "Pay by", day(data.until)]] : []), ...(kind !== "receipt" && data.against ? [["Quotation", data.against]] : []),
    [kind === "receipt" ? "Received" : kind === "quote" ? "Total" : off ? "Amount" : "Amount to pay", rupees(kind === "receipt" ? paid!.amount : b.total)]];
  path(box(WIDTH, 46, 10), LEFT, y, PALE);
  facts.forEach(([k, v], i) => {
    const x = LEFT + 16 + (i * (WIDTH - 20)) / facts.length;
    text(k, x, y + 18, 8, { color: SOFT });
    text(v, x, y + 34, 11, { bold: true, color: i === facts.length - 1 ? VIOLET : INK, max: (WIDTH - 20) / facts.length - 12 });
  });
  y += 46;

  /* both sides */
  const place = (code: string) => (taxed && code ? `State: ${STATES[code]} (${code})` : "");
  const sides = [
    [kind === "quote" ? "Prepared for" : kind === "receipt" ? "Received from" : "Bill to", client.name, [client.person && client.person !== client.name && `Attn. ${client.person}`, client.address, client.gstin && `GSTIN: ${client.gstin}`, place(client.state), [client.phone, client.email].filter(Boolean).join(", ")]],
    [kind === "receipt" ? "Received by" : "From", company.name, [company.address, taxed && company.gstin && `GSTIN: ${company.gstin}`, place(company.state), company.pan && kind !== "quote" && `PAN: ${company.pan}`, [company.phone, company.email].filter(Boolean).join(", ")]],
  ] as [string, string, (string | false)[]][];
  const start = y + 26, half = WIDTH / 2 - 14;
  y = Math.max(...sides.map(([label, name, rows], i) => {
    const x = LEFT + i * (WIDTH / 2 + 14);
    let at = start;
    text(label, x, at, 8.5, { color: VIOLET, bold: true });
    for (const row of wrap(name, 12, half, true)) text(row, x, (at += 16), 12, { bold: true });
    for (const row of rows.filter(Boolean).flatMap((r) => wrap(r as string, 9, half))) text(row, x, (at += 13), 9, { color: SOFT });
    return at;
  }));

  if (kind === "receipt") receipt();
  else {
    if (data.title.trim()) { y += 14; for (const row of wrap(data.title.trim(), 16, WIDTH, true)) text(row, LEFT, (y += 20), 16, { bold: true }); }
    if (data.intro.trim()) { y += data.title.trim() ? 3 : 14; for (const row of wrap(data.intro.trim(), 9.5, WIDTH)) { room(16); y += 14; text(row, LEFT, y, 9.5, { color: SOFT }); } }
    items();
    totals();
    if (kind === "quote") quote(); else payTo();
    if (list(data.terms).length) { heading("Terms"); bullets(data.terms, true); }
    sign();
  }

  function items() {
    const X = { price: RIGHT - 92, qty: RIGHT - 172, sac: RIGHT - 246 }, first = LEFT + 30, max = (taxed ? X.sac - 44 : X.qty - 62) - first;
    const head = () => {
      path(box(WIDTH, 24, 7), LEFT, y, NAVY);
      const o = { bold: true, color: WHITE };
      text("#", LEFT + 12, y + 15.5, 8.5, o); text("Service", first, y + 15.5, 8.5, o);
      if (taxed) text("SAC / HSN", X.sac, y + 15.5, 8.5, { ...o, right: true });
      text("Quantity", X.qty, y + 15.5, 8.5, { ...o, right: true }); text("Price", X.price, y + 15.5, 8.5, { ...o, right: true }); text("Amount", RIGHT - 10, y + 15.5, 8.5, { ...o, right: true });
      y += 24;
    };
    y += 20;
    room(90);
    head();
    data.items.forEach((i, n) => {
      const name = wrap(i.name.trim(), 10, max, true), notes = list(i.details), many = notes.length > 1, details = notes.flatMap((l) => wrap(l, 8.5, many ? max - 9 : max).map((row, k) => [row, !k] as const));
      const h = 13 + name.length * 13 + details.length * 11.8 + 5;
      if (room(h)) head();
      let at = y + 6;
      text(String(n + 1), LEFT + 12, at + 12, 9, { color: SOFT });
      for (const row of name) text(row, first, (at += 12.5), 10, { bold: true });
      const top = y + 18.5;
      if (taxed) text(i.sac || "-", X.sac, top, 9, { right: true, color: SOFT });
      text(`${i.qty.toLocaleString("en-IN")}${i.unit ? ` ${i.unit}${i.qty > 1 ? "s" : ""}` : ""}`, X.qty, top, 9, { right: true, max: 60 });
      text(money(i.price), X.price, top, 9, { right: true, max: 74 }); text(money(amountOf(i)), RIGHT - 10, top, 9.5, { right: true, bold: true, max: 78 });
      at += 1.5;
      for (const [row, dot] of details) { at += 11.8; if (dot && many) text("•", first, at, 8.5, { color: VIOLET }); text(row, first + (many ? 9 : 0), at, 8.5, { color: SOFT }); }
      y += h;
      line(y);
    });
  }

  function totals() {
    const rate = (n: number) => `${Number(n.toFixed(2))}%`, inside = data.gst.mode === "inside";
    const rows: [string, string][] = [];
    if (c.discount || taxed || c.roundOff) rows.push([inside ? "Price with GST" : "Subtotal", money(c.subtotal)]);
    if (c.discount) rows.push([data.discount.kind === "percent" ? `Discount (${rate(data.discount.value)})` : "Discount", `− ${money(c.discount)}`]);
    if (taxed && (inside || c.discount)) rows.push(["Value before GST", money(c.taxable)]);
    if (taxed) rows.push(...(same ? [[`CGST ${rate(data.gst.rate / 2)}`, money(c.cgst)], [`SGST ${rate(data.gst.rate / 2)}`, money(c.sgst)]] : [[`IGST ${rate(data.gst.rate)}`, money(c.igst)]]) as [string, string][]);
    if (c.roundOff) rows.push(["Round off", `${c.roundOff < 0 ? "− " : ""}${money(c.roundOff)}`]);
    const w = 236, x = RIGHT - w, h = 10 + rows.length * 17 + 40;
    room(h + 6);
    const top = y + 6;
    let at = top + 2;
    for (const [k, v] of rows) { at += 17; text(k, x + 12, at, 9, { color: SOFT }); text(v, RIGHT - 10, at, 9.5, { right: true }); }
    at += 9;
    path(box(w, 34, 9), x, at, VIOLET);
    text(taxed ? "Total with GST" : "Total", x + 12, at + 21.5, 10.5, { bold: true, color: WHITE });
    text(money(b.total), RIGHT - 10, at + 22.5, 14, { bold: true, right: true, color: WHITE, max: 128 });
    text("Amount in words", LEFT, top + 19, 8.5, { bold: true, color: VIOLET });
    let low = top + 20;
    for (const row of wrap(inWords(b.total), 9.5, WIDTH - w - 30)) text(row, LEFT, (low += 13), 9.5);
    if (taxed && kind === "invoice") { text(`Place of supply: ${STATES[client.state]} (${client.state})`, LEFT, (low += 17), 9, { color: SOFT }); text("Tax payable on reverse charge: No", LEFT, (low += 13), 9, { color: SOFT }); }
    y = Math.max(at + 34, low);
  }

  function quote() {
    if (data.parts.length) {
      heading("Payment plan", data.parts.length * 22 + 6);
      const each = planAmounts(b.total, data.parts);
      y += 4;
      data.parts.forEach((p, i) => {
        room(24);
        path("M8 0A8 8 0 1 0 8 16A8 8 0 1 0 8 0Z", LEFT, y + 3, PALE);
        text(String(i + 1), LEFT + 8 - width(String(i + 1), 8.5, true) / 2, y + 14, 8.5, { bold: true, color: VIOLET });
        text(p.label.trim(), LEFT + 26, y + 14.5, 9.5, { max: 300 }); text(`${p.percent}%`, RIGHT - 120, y + 14.5, 9.5, { right: true, color: SOFT }); text(money(each[i]), RIGHT - 10, y + 14.5, 9.5, { right: true, bold: true });
        y += 22;
        line(y);
      });
    }
    for (const [name, body] of [["Timeline", data.timeline], ["Not included", data.excluded]]) if (list(body).length) { heading(name); bullets(body); }
  }

  function payTo() {
    const rows = ([["Account name", company.account && (company.account_name || company.name)], ["Bank", company.account && company.bank], ["Account number", company.account], ["IFSC code", company.account && company.ifsc], ["UPI ID", company.upi]] as const).filter(([, v]) => v);
    if (!rows.length || off) return;
    const h = Math.max(rows.length * 15 + 16, company.upi ? 104 : 0);
    room(h + 40);
    y += 24;
    text("How to pay", LEFT, y, 11.5, { bold: true, color: NAVY });
    y += 9;
    path(box(WIDTH, h, 10), LEFT, y, PALE);
    rows.forEach(([k, v], i) => { text(k, LEFT + 16, y + 21 + i * 15, 9, { color: SOFT }); text(v!, LEFT + 112, y + 21 + i * 15, 9.5, { bold: true, max: 240 }); });
    if (company.upi) {
      const qr = qrPath(upiLink(b, company)), size = 84, x = RIGHT - size - 14;
      path(box(size + 8, size + 8, 6), x - 4, y + 6, WHITE);
      path(qr.d, x, y + 10, INK, size / qr.size);
      text("Scan to pay with", x - 14, y + 46, 9, { right: true, color: SOFT });
      text("any UPI app", x - 14, y + 58, 9, { right: true, color: SOFT });
    }
    y += h;
  }

  function sign() {
    const both = kind === "quote", h = company.stamp ? 104 : 74;
    room(h + 14);
    y += 14;
    const x = both ? LEFT : RIGHT - 210, end = y + h - 14;
    text(`For ${company.name}`, x, y + 14, 9.5, { bold: true, max: 230 });
    if (company.stamp) page.push({ t: "stamp", x: x + 118, y: y + 20, size: 70 });
    line(end - 16, x, 112, SOFT);
    text(company.signer || "Authorised signatory", x, end - 3, 9, { color: SOFT, max: 116 });
    if (both) {
      const at = LEFT + WIDTH / 2 + 14;
      text("Accepted by the client", at, y + 14, 9.5, { bold: true });
      for (const [i, k] of ["Name", "Signature", "Date"].entries()) { const row = y + 40 + i * 22; text(k, at, row, 9, { color: SOFT }); line(row + 2, at + 54, WIDTH / 2 - 68, SOFT); }
    }
    y = end;
  }

  function receipt() {
    const p = paid!, all = (Math.round(p.amount * 100) + Math.round(p.tds * 100)) / 100, t = taxOf(all, data.gst, same);
    y += 24;
    path(box(WIDTH, 84, 14), LEFT, y, VIOLET);
    text("We have received", LEFT + 22, y + 27, 10, { color: WHITE });
    text(rupees(p.amount), LEFT + 22, y + 60, 30, { bold: true, color: WHITE, max: 210 });
    wrap(inWords(p.amount), 10, 230).forEach((row, i, a) => text(row, RIGHT - 22, y + 49 - (a.length - 1) * 7 + i * 14, 10, { right: true, color: WHITE }));
    y += 92;
    const rows = [["For", data.title], ["Against", data.against ? `Invoice ${data.against}` : taxed ? "Advance payment" : ""], ["Paid by", p.how], ["Reference number", p.reference],
      ...(p.tds ? [["TDS cut by the client", money(p.tds)], ["Total settled", money(all)]] : []),
      ...(taxed ? [["Value before GST", money(t.taxable)], ...(same ? [[`CGST ${data.gst.rate / 2}%`, money(t.cgst)], [`SGST ${data.gst.rate / 2}%`, money(t.sgst)]] : [[`IGST ${data.gst.rate}%`, money(t.igst)]]), ["Place of supply", `${STATES[client.state]} (${client.state})`]] : []),
      ...(p.left !== undefined ? [["Still to pay on this invoice", p.left ? money(p.left) : "Nothing, fully paid"]] : [])].filter(([, v]) => v);
    for (const [k, v] of rows) {
      const lines = wrap(v, 10, WIDTH - 180, true);
      text(k, LEFT + 4, y + 19, 9.5, { color: SOFT });
      lines.forEach((row, i) => text(row, LEFT + 176, y + 19 + i * 14, 10, { bold: true }));
      y += 16 + lines.length * 14;
      line(y);
    }
    if (list(data.terms).length) { heading("Note"); bullets(data.terms); }
    y += 10;
    sign();
    text("Thank you for your payment.", LEFT, y - 3, 10.5, { bold: true, color: NAVY });
  }

  const foot = [company.name, company.cin && `CIN: ${company.cin}`, company.website].filter(Boolean).join("   ");
  pages.forEach((p, i) => { page = p; text(foot, LEFT, 779, 8, { color: SOFT, max: 420 }); text(`Page ${i + 1} of ${pages.length}`, RIGHT, 779, 8, { right: true, color: SOFT }); });
  return pages;
}

export type BillAssets = { regular: ArrayBuffer | Uint8Array; bold: ArrayBuffer | Uint8Array; stamp: ArrayBuffer | Uint8Array };

export async function createBillPdf(b: Bill, a: BillAssets): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fonts = await embedFonts(doc, { ...a, letterhead: a.stamp });
  const pages = billPages(b, fonts), stamp = b.data.company.stamp ? await doc.embedPng(a.stamp) : undefined;
  const colour = (hex: string) => rgb(...([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]));
  for (const marks of pages) {
    const page = doc.addPage([A4.width, A4.height]);
    for (const m of marks) {
      if (m.t === "text") page.drawText(m.text, { x: m.x, y: A4.height - m.y, size: m.size, font: m.bold ? fonts.bold : fonts.regular, color: colour(m.color) });
      else if (m.t === "path") page.drawSvgPath(m.d, { x: m.x, y: A4.height - m.y, scale: m.scale, color: colour(m.color), borderWidth: 0 });
      else if (stamp) page.drawImage(stamp, { x: m.x, y: A4.height - m.y - m.size, width: m.size, height: m.size });
    }
  }
  doc.setTitle(`${KIND[b.kind]} ${b.number}`);
  doc.setAuthor(b.data.company.name);
  return doc.save();
}
