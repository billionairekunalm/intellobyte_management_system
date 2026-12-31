import { A4, type Mark } from "../lib/bill-pdf.ts";

/** Draws exactly what the PDF will contain, at the same positions. */
export default function BillPages({ pages, label }: { pages: Mark[][]; label: string }) {
  return pages.map((marks, n) => (
    <svg key={n} className="sheet bill-page" viewBox={`0 0 ${A4.width} ${A4.height}`} role="img" aria-label={`${label}, page ${n + 1}. ${marks.map((m) => (m.t === "text" ? m.text : "")).filter(Boolean).join(" ")}`}>
      {marks.map((m, i) => m.t === "text" ? <text key={i} x={m.x} y={m.y} fill={m.color} style={{ fontSize: m.size, fontWeight: m.bold ? 700 : 500 }}>{m.text}</text>
        : m.t === "path" ? <path key={i} d={m.d} fill={m.color} transform={`translate(${m.x} ${m.y}) scale(${m.scale})`} />
        : <image key={i} href="/letter/stamp.png" x={m.x} y={m.y} width={m.size} height={m.size} />)}
    </svg>
  ));
}
