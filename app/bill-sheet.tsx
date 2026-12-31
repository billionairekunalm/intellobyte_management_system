"use client";
import { useEffect, useRef, useState } from "react";
import { getBillKit } from "../lib/bill-store.ts";
import { billFile, billMessage, KIND, leftOf, partItem, receiptsOf, standing, type Bill, type Item } from "../lib/bills.ts";
import { billPages, createBillPdf, type Mark } from "../lib/bill-pdf.ts";
import { download, message } from "../lib/client.ts";
import { rupees } from "../lib/expenses.ts";
import { longDate, today } from "../lib/letter.ts";
import { phoneDigits } from "../lib/projects.ts";
import BillPages from "./bill-page";
import { Icon } from "./icons";

/** One saved bill: see it, send it, and take the next step. */
export default function BillSheet({ bill: b, bills, fresh, close, edit, copy, invoice, pay, status, remove, show }: {
  bill: Bill; bills: Bill[]; fresh?: boolean; close: () => void; edit: () => void; copy: () => void; invoice: (items?: Item[], part?: number) => void; pay: () => void; status: (s: Bill["status"]) => void; remove: () => void; show: (b: Bill) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [pages, setPages] = useState<Mark[][]>([]);
  const [file, setFile] = useState<File>(); // made as soon as the sheet opens: phones only allow sharing right after a tap
  const [error, setError] = useState("");
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    setFile(undefined);
    let on = true;
    getBillKit().then(async ({ fonts, assets }) => {
      if (!on) return;
      setPages(billPages(b, fonts));
      const pdf = await createBillPdf(b, assets);
      if (on) setFile(new File([pdf as BlobPart], billFile(b), { type: "application/pdf" }));
    }).catch((e) => on && setError(message(e)));
    return () => { on = false; };
  }, [b]);

  const what = KIND[b.kind].toLowerCase(), off = b.status === "cancelled", left = leftOf(b, bills), words = billMessage(b, b.kind === "invoice" ? left : b.total);
  const canShare = !!file && !!navigator.canShare?.({ files: [file] }), phone = phoneDigits(b.data.client.phone), at = standing(b, bills, today());
  async function share() {
    try { await navigator.share({ files: [file!], title: `${KIND[b.kind]} ${b.number}`, text: words }); }
    catch (e) { if (!(e instanceof DOMException && e.name === "AbortError")) setError("Sharing did not work. Press Download, then attach the file yourself."); }
  }
  const made = bills.filter((x) => x.parent_id === b.id), parts = b.data.parts;
  const billed = (i: number) => made.some((x) => x.status !== "cancelled" && (x.data.part === undefined || x.data.part === i));
  const newest = b.kind === "quote" || !bills.some((x) => x.kind === b.kind && x.number > b.number && x.number.length >= b.number.length);

  return (
    <dialog ref={dialog} className="card letter-sheet bill-sheet" aria-labelledby="bill-title" onCancel={(e) => { e.preventDefault(); close(); }} onClick={(e) => { if (e.target === dialog.current) close(); }}>
      <div className="head"><div><h1 id="bill-title">{fresh ? `${b.number} is ready` : b.number}</h1><small>{b.data.client.name}, {rupees(b.total)}</small></div><button className="round" onClick={close} aria-label="Close"><Icon name="close" /></button></div>
      <p><span className={`stand ${at.tone}`}>{at.text}</span>{b.kind === "invoice" && left > 0 && left < b.total && <> {rupees(left)} left to pay</>}</p>
      {error && <p className="notice bad" role="alert">{error}</p>}
      <div className="send">
        {canShare && <button className="primary" onClick={share}><Icon name="share" />Share {what}</button>}
        <button className={canShare ? "" : "primary"} disabled={!file} onClick={() => download(file!, file!.name, file!.type)}><Icon name="download" />Download</button>
        {phone ? <a href={`https://wa.me/${phone}?text=${encodeURIComponent(words)}`} target="_blank" rel="noreferrer">WhatsApp message</a>
          : <a href={`mailto:${encodeURIComponent(b.data.client.email)}?subject=${encodeURIComponent(`${KIND[b.kind]} ${b.number} - ${b.data.company.name}`)}&body=${encodeURIComponent(words)}`}><Icon name="letters" />Write email</a>}
      </div>
      <p className="hint">{canShare ? "Share sends the PDF itself. " : ""}The {phone ? "WhatsApp message" : "email"} has only the words, so attach the PDF there yourself.</p>
      {b.kind === "quote" && b.status !== "declined" && (
        <section className="next-step">
          <h2>{b.status === "accepted" ? "Make the invoice" : "Did the client agree?"}</h2>
          {b.status === "open" ? <div className="chips"><button className="dark" onClick={() => status("accepted")}>Yes, accepted</button><button onClick={() => status("declined")}>No</button></div>
            : <div className="chips">
              {parts.map((p, i) => <button key={i} disabled={billed(i)} onClick={() => invoice([partItem(b, i)], i)}>{billed(i) ? "✓ " : ""}{p.label}, {p.percent}%</button>)}
              <button className={parts.length ? "" : "dark"} disabled={made.some((x) => x.status !== "cancelled")} onClick={() => invoice()}>Full amount</button>
            </div>}
        </section>
      )}
      {b.kind === "invoice" && left > 0 && <button className="next-one" onClick={pay}><Icon name="plus" />Record a payment</button>}
      {made.length > 0 && <ul className="entries sent two-col" aria-label={b.kind === "quote" ? "Invoices from this quotation" : "Receipts for this invoice"}>{made.map((x) => <li key={x.id}><div><button className="cover" onClick={() => show(x)}>{x.number}</button><small>{longDate(x.issued_on)}, {standing(x, bills, today()).text.toLowerCase()}</small></div><b className="sum">{rupees(x.total)}</b></li>)}</ul>}
      <BillPages pages={pages} label={`${KIND[b.kind]} ${b.number}`} />
      <div className="chips">
        {b.kind !== "receipt" && !off && !made.some((x) => x.status !== "cancelled") && <button onClick={edit}>Edit</button>}
        {b.kind !== "receipt" && <button onClick={copy}>Make a copy</button>}
        {b.kind === "quote" && b.status !== "open" && <button onClick={() => status("open")}>Mark as waiting</button>}
        {b.kind !== "quote" && !off && !receiptsOf(b, bills).length && <button className="danger" onClick={() => status("cancelled")}>Cancel this {what}</button>}
        {newest && !made.length && <button className="danger" onClick={remove}>Delete</button>}
      </div>
    </dialog>
  );
}
