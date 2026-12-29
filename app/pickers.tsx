"use client";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { addMonths, longDate, monthDays, shiftDays, today } from "../lib/letter.ts";

/** The browser's own lists and calendars cannot be styled, so these replace them: a sheet from the bottom on a phone, a panel under the box on a computer. */

type Common = { label: string; hide?: boolean; className?: string };

function Field({ label, hide, className = "", filled, shown, panel }: Common & { filled: boolean; shown: React.ReactNode; panel: (close: () => void) => React.ReactNode }) {
  const id = useId(), box = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <div className={`field ${className}`}>
      <span id={`${id}l`} className={hide ? "sr" : undefined}>{label}</span>
      <button type="button" ref={box} className={filled ? "pick" : "pick blank"} aria-haspopup="dialog" aria-labelledby={`${id}l ${id}v`} onClick={() => setOpen(true)}>
        <span id={`${id}v`}>{shown}</span>
      </button>
      {open && <Panel title={label} box={box.current!} close={() => setOpen(false)}>{panel(() => setOpen(false))}</Panel>}
    </div>
  );
}

function Panel({ title, box, close, children }: { title: string; box: HTMLElement; close: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const d = ref.current!, view = window.visualViewport, wide = matchMedia("(min-width: 861px)").matches;
    d.showModal();
    if (wide) {
      const b = box.getBoundingClientRect(), width = Math.max(b.width, 348);
      d.style.width = `${width}px`;
      d.style.maxHeight = `${Math.min(460, innerHeight - 20)}px`;
      const high = d.offsetHeight, under = b.bottom + 7, fits = under + high <= innerHeight - 10;
      d.style.left = `${Math.max(10, Math.min(b.left, innerWidth - width - 10))}px`;
      // Under the box, else above it, else as low as the window allows.
      if (!fits && b.top - 7 - high >= 10) { d.style.top = "auto"; d.style.bottom = `${innerHeight - b.top + 7}px`; }
      else { d.style.top = `${fits ? under : Math.max(10, innerHeight - high - 10)}px`; d.style.bottom = "auto"; }
    }
    d.querySelector<HTMLElement>(wide ? "input, [aria-current=true], [data-first]" : "[aria-current=true]")?.focus();
    d.querySelector("[aria-current=true]")?.scrollIntoView({ block: "center" });
    // On a phone the sheet stays above the keyboard. On a computer the panel closes when the page under it moves.
    const fit = () => { d.style.setProperty("--view", `${view!.height}px`); d.style.setProperty("--keys", `${Math.max(0, innerHeight - view!.height - view!.offsetTop)}px`); };
    const moved = (e: Event) => { if (wide && !d.contains(e.target as Node)) close(); };
    if (!wide && view) { fit(); view.addEventListener("resize", fit); view.addEventListener("scroll", fit); }
    document.addEventListener("scroll", moved, true);
    return () => { view?.removeEventListener("resize", fit); view?.removeEventListener("scroll", fit); document.removeEventListener("scroll", moved, true); d.close(); }; // closing gives the focus back to the box
  }, []);
  return createPortal(
    <dialog ref={ref} className="pop" aria-label={title} onCancel={(e) => { e.preventDefault(); e.stopPropagation(); close(); }} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="pop-in">
        <div className="bar"><b>{title}</b><button type="button" onClick={close}>Close</button></div>
        {children}
      </div>
    </dialog>, document.body);
}

export type Option = { value: string; label: string; sub?: string; group?: string; colour?: string };

/** Choose one from a list. A long list gets a search box, and options with a colour get a tile. */
export function Pick({ value, options, onChange, none = "Nothing matches.", ...field }: Common & { value: string; options: Option[]; onChange: (value: string) => void; none?: string }) {
  const now = options.find((o) => o.value === value);
  return <Field {...field} filled={!!now?.value} shown={now ? <>{now.label}{now.sub && <small>{now.sub}</small>}</> : "Choose"} panel={(close) => <List options={options} value={value} none={none} pick={(v) => { close(); if (v !== value) onChange(v); }} />} />;
}

function List({ options, value, none, pick }: { options: Option[]; value: string; none: string; pick: (value: string) => void }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase(), found = options.filter((o) => (q ? !!o.value && `${o.label} ${o.sub ?? ""}`.toLowerCase().includes(q) : true));
  const tiles = options.some((o) => o.colour);
  const step = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" && e.target instanceof HTMLInputElement) { e.preventDefault(); if (q && found[0]) pick(found[0].value); }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>("input, .opts button")];
    all[Math.max(0, Math.min(all.length - 1, all.indexOf(document.activeElement as HTMLElement) + (e.key === "ArrowDown" ? 1 : -1)))]?.focus();
  };
  return (
    <div className={options.length > 7 ? "list long" : "list"} onKeyDown={step}>
      {options.length > 7 && <input type="search" aria-label="Search this list" placeholder="Search" autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)} />}
      <div className="opts">
        {found.map((o, i) => (
          <div key={o.value + o.label}>
            {o.group && o.group !== found[i - 1]?.group && <p>{o.group}</p>}
            <button type="button" data-first={i ? undefined : ""} aria-current={o.value === value ? "true" : undefined} onClick={() => pick(o.value)}>
              {tiles && <i className={o.colour ?? "plain"} aria-hidden="true">{o.colour ? [...o.label][0].toUpperCase() : "–"}</i>}
              <span>{o.label}{o.sub && <small>{o.sub}</small>}</span>
              {o.value === value && <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.500l4.500 4.500L19 7.500" /></svg>}
            </button>
          </div>
        ))}
        {!found.length && <p className="hint">{none}</p>}
      </div>
    </div>
  );
}

const real = (d: string) => /^\d{4}-\d\d-\d\d$/.test(d) && !isNaN(Date.parse(d));
const shortDate = (d: string) => longDate(d).replace(/ (\w{3})\w* /, " $1 ");

/** Choose a day. `ahead` offers shortcuts for coming dates, `clear` lets the date be left empty. */
export function DatePick({ value, onChange, min = "", max = "", ahead, clear, ...field }: Common & { value: string; onChange: (value: string) => void; min?: string; max?: string; ahead?: boolean; clear?: boolean }) {
  const date = real(value) ? value : "";
  return <Field {...field} className={`date ${field.className ?? ""}`} filled={!!date} shown={date ? shortDate(date) : "Choose a date"}
    panel={(close) => <Calendar value={date} min={min} max={max || "9999"} ahead={ahead} clear={clear && !!date} pick={(d) => { close(); if (d !== value) onChange(d); }} />} />;
}

function Calendar({ value, min, max, ahead, clear, pick }: { value: string; min: string; max: string; ahead?: boolean; clear?: boolean; pick: (date: string) => void }) {
  const now = today(), ok = (d: string) => d >= min && d <= max;
  const [at, setAt] = useState(() => value || (ok(now) ? now : now < min ? min : max)); // the day the arrow keys are on; its month is shown
  const [months, setMonths] = useState(false); // choosing a month and year instead of a day
  const grid = useRef<HTMLDivElement>(null), keys = useRef(false);
  const month = at.slice(0, 7), first = `${month}-01`, { blanks, days } = monthDays(month);
  const back = months ? addMonths(first, -12) : addMonths(first, -1), next = months ? addMonths(first, 12) : addMonths(first, 1);
  const can = (start: string, n = 1) => shiftDays(addMonths(start, n), -1) >= min && start <= max; // is any day in these months allowed?
  useEffect(() => { if (keys.current) grid.current?.querySelector<HTMLElement>(`[data-date="${at}"]`)?.focus(); keys.current = false; }, [at]);

  function key(e: React.KeyboardEvent) {
    const moves: Record<string, () => string> = { ArrowLeft: () => shiftDays(at, -1), ArrowRight: () => shiftDays(at, 1), ArrowUp: () => shiftDays(at, -7), ArrowDown: () => shiftDays(at, 7), PageUp: () => addMonths(at, -1), PageDown: () => addMonths(at, 1) };
    const to = moves[e.key]?.();
    if (!to) return;
    e.preventDefault();
    if (ok(to)) { keys.current = true; setAt(to); }
  }
  const quick = ([["Today", now], ...(ahead ? [["In a week", shiftDays(now, 7)], ["In a month", addMonths(now, 1)]] : [["Yesterday", shiftDays(now, -1)]])]).filter(([, d]) => ok(d));
  const turn = (to: string, name: string, path: string, on: boolean) => <button type="button" className="turn" aria-label={name} disabled={!on} onClick={() => setAt(to)}><svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={path} /></svg></button>;
  const year = month.slice(0, 4), name = longDate(first).slice(2);

  return (
    <div className="cal">
      <div className="top-row">
        {turn(back, months ? "Year before" : "Month before", "M14 6l-6 6 6 6", months ? can(`${+year - 1}-01-01`, 12) : can(back))}
        <button type="button" className="when-title" aria-expanded={months} aria-label={`${name}, choose month and year`} onClick={() => setMonths(!months)}>{months ? year : name}<svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5" /></svg></button>
        {turn(next, months ? "Year after" : "Month after", "M10 6l6 6-6 6", months ? can(`${+year + 1}-01-01`, 12) : can(next))}
      </div>
      {months ? (
        <div className="months">
          {Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}-01`).map((m) => (
            <button type="button" key={m} disabled={!can(m)} aria-current={value.startsWith(m.slice(0, 7)) ? "true" : undefined} aria-label={longDate(m).slice(2)} onClick={() => { setAt(m); setMonths(false); }}>{longDate(m).slice(2, 5)}</button>
          ))}
        </div>
      ) : (
        <div className="grid" ref={grid} onKeyDown={key}>
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <span key={d} aria-hidden="true">{d}</span>)}
          {days.map((d, i) => (
            <button type="button" key={d} data-date={d} data-first={d === at ? "" : undefined} style={i ? undefined : { gridColumnStart: blanks + 1 }} tabIndex={d === at ? 0 : -1} disabled={!ok(d)}
              className={d === now ? "now" : undefined} aria-current={d === value ? "true" : undefined} aria-label={longDate(d) + (d === now ? ", today" : "")} onClick={() => pick(d)}>{i + 1}</button>
          ))}
        </div>
      )}
      <div className="quick-days">
        {quick.map(([text, d]) => <button type="button" key={text} onClick={() => pick(d)}>{text}</button>)}
        {clear && <button type="button" className="empty-it" onClick={() => pick("")}>Remove date</button>}
      </div>
    </div>
  );
}
