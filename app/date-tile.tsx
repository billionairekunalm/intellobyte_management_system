import { CATEGORIES } from "../lib/expenses.ts";
import { STATUS, type Project } from "../lib/projects.ts";
import type { Option } from "./pickers";

export const COLOURS = ["sun", "coral", "peri", "teal", "sky"];
// One colour for each entry in CATEGORIES; anything else is sand.
const CATEGORY = ["sun", "coral", "peri", "teal", "sky", "orange", "pink", "mint", "olive", "violet", "sand"];
export const categoryColour = (c: string) => CATEGORY[CATEGORIES.indexOf(c)] ?? "sand";

/** Every client's project for a list, live ones first. */
export const clientOptions = (projects: Project[]): Option[] =>
  projects.map((p, i) => ({ value: p.id, label: p.client_name || p.name, sub: p.client_name ? p.name : "No client name", group: STATUS[p.status], colour: COLOURS[i % COLOURS.length] }))
    .sort((a, b) => Object.values(STATUS).indexOf(a.group) - Object.values(STATUS).indexOf(b.group) || a.label.localeCompare(b.label));

/** The day in big numbers. For expenses, the colour is the category's. */
export function DateTile({ date, category, colour }: { date: string; category?: string; colour?: string }) {
  const month = new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" });
  return <time className={`tile ${colour ?? categoryColour(category ?? "")}`} dateTime={date}><b>{Number(date.slice(8))}</b>{month}</time>;
}
