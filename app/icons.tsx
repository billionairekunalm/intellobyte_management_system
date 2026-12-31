// Line icons drawn on a 24 × 24 grid.
const PATHS = {
  home: "M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z",
  projects: "M4 9h16v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM9 9V6a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3M4 14h16",
  expenses: "M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 7V6a2 2 0 0 1 2-2h10M16 13.5h.01",
  bills: "M6 3.500h12v17l-3-2-3 2-3-2-3 2zM9.500 8.500h5M9.500 12.500h5",
  renewals: "M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM8 3.500V7M16 3.500V7M4 10.500h16M9 15.200l2.200 2.100 4-4",
  accounts: "M4 6a2 2 0 0 1 2-2h3.5l2.5 3H18a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z",
  letters: "M4 6h16v12H4zM4.5 6.5L12 13l7.500-6.500",
  out: "M10 4H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4M15 8l4 4-4 4M19 12H10",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6L6 18",
  share: "M12 15V4M8 7.500l4-4 4 4M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7",
  download: "M12 4v11M7.500 11l4.500 4.500L16.500 11M5 20h14",
  arrow: "M5 12h14M13 6l6 6-6 6",
};
export type IconName = keyof typeof PATHS;
export const Icon = ({ name }: { name: IconName }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>
);
/** Decoration only, so screen readers skip it. */
export const Art = ({ name, className }: { name: string; className?: string }) => <img className={className ?? "art"} src={`/art/${name}.svg`} alt="" />;
