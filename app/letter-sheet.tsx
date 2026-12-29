"use client";
import { useEffect, useRef, useState } from "react";
import { download, getKit, message } from "../lib/client.ts";
import { COMPANY, createPdf, fileName, layout, position, type Letter, type Line } from "../lib/letter.ts";
import { Icon } from "./icons";
import Preview from "./preview";

const subject = `Internship Offer Letter - ${COMPANY}`;
const words = (l: Letter) => `Dear ${l.student_name},\n\nCongratulations! Please find attached your offer letter for the position of ${position(l.role_title)} at ${COMPANY}.\n\nRegards,\n${COMPANY}`;

/** One letter, opened on top of the page. A draft can only be looked at; a saved letter can be shared, downloaded and emailed. */
export default function LetterSheet({ letter: l, title, draft, close, next, remove }: { letter: Letter; title: string; draft?: boolean; close: () => void; next?: () => void; remove?: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [file, setFile] = useState<File>(); // made as soon as the sheet opens: phones only allow sharing right after a tap
  const [error, setError] = useState("");

  useEffect(() => {
    dialog.current?.showModal();
    getKit().then(async ({ fonts, assets }) => {
      setLines(layout(l, fonts));
      if (!draft) setFile(new File([(await createPdf(l, assets)) as BlobPart], fileName(l), { type: "application/pdf" }));
    }).catch((e) => setError(message(e)));
  }, []);

  const canShare = !!file && !!navigator.canShare?.({ files: [file] });
  async function share() {
    try { await navigator.share({ files: [file!], title: subject, text: words(l) }); }
    catch (e) { if (!(e instanceof DOMException && e.name === "AbortError")) setError("Sharing did not work. Press Download, then attach the file yourself."); }
  }
  const save = () => download(file!, file!.name, file!.type);

  return (
    <dialog ref={dialog} className="card letter-sheet" aria-labelledby="sheet-title" onCancel={(e) => { e.preventDefault(); close(); }} onClick={(e) => { if (e.target === dialog.current) close(); }}>
      <div className="head"><h1 id="sheet-title">{title}</h1><button className="round" onClick={close} aria-label="Close"><Icon name="close" /></button></div>
      {error && <p className="notice bad" role="alert">{error}</p>}
      {!draft && (
        <>
          <div className="send">
            {canShare && <button className="primary" onClick={share}><Icon name="share" />Share letter</button>}
            <button className={canShare ? "" : "primary"} disabled={!file} onClick={save}><Icon name="download" />Download</button>
            <a href={`mailto:${encodeURIComponent(l.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(words(l))}`}><Icon name="letters" />Write email</a>
          </div>
          {next && <button className="next-one" onClick={next}>Next student<Icon name="arrow" /></button>}
          <p className="hint">{canShare ? "Share sends the PDF in WhatsApp, Gmail or any app. Write email opens a ready message, but you attach the PDF yourself." : "Write email opens a ready message. Attach the downloaded PDF to it."}</p>
        </>
      )}
      <Preview lines={lines} />
      {remove && <div className="chips"><button className="danger" onClick={remove} aria-label={`Delete letter for ${l.student_name}`}>Delete this letter</button></div>}
    </dialog>
  );
}
