import { CATEGORIES } from "../lib/expenses.ts";

export const COLOURS = ["sun", "coral", "peri", "teal", "sky"];
// One colour for each entry in CATEGORIES; anything else is sand.
const CATEGORY = ["sun", "coral", "peri", "teal", "sky", "orange", "pink", "mint", "olive", "violet", "sand"];
export const categoryColour = (c: string) => CATEGORY[CATEGORIES.indexOf(c)] ?? "sand";

/** The day in big numbers. For expenses, the colour is the category's. */
export function DateTile({ date, category, colour }: { date: string; category?: string; colour?: string }) {
  const month = new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" });
  return <time className={`tile ${colour ?? categoryColour(category ?? "")}`} dateTime={date}><b>{Number(date.slice(8))}</b>{month}</time>;
}
