import { rupees, type Bar } from "../lib/expenses.ts";

/** The tallest bar carries its amount. Every bar shows its own on hover, and in the list for screen readers. */
export default function Bars({ data }: { data: Bar[] }) {
  const most = Math.max(...data.map((b) => b.sum));
  const peak = most > 0 ? data.findIndex((b) => b.sum === most) : -1;
  return (
    <ul className={data.length > 12 ? "bars days" : "bars"}>
      {data.map((b, i) => (
        <li key={b.name} title={`${b.name}: ${rupees(b.sum)}`} className={i === peak ? "peak" : undefined} style={{ "--h": most ? b.sum / most : 0 } as React.CSSProperties}>
          <span className="sr">{b.name}: {rupees(b.sum)}</span>
          <i>{i === peak && <em className={i < data.length * 0.15 ? "start" : i >= data.length * 0.8 ? "end" : undefined}>{rupees(b.sum)}</em>}</i>
          <small aria-hidden="true">{b.label}</small>
        </li>
      ))}
    </ul>
  );
}
