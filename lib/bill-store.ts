import { NO_COMPANY, type Bill, type Company, type Service } from "./bills.ts";
import type { BillAssets } from "./bill-pdf.ts";
import { load, supabase } from "./client.ts";
import { embedFonts, type Fonts } from "./letter.ts";

const COLUMNS = "id, rev, kind, number, issued_on, status, project_id, parent_id, total, data";

export async function loadBills(): Promise<Bill[]> {
  const all: Bill[] = [];
  for (;;) {
    const { data, error } = await supabase.from("bills").select(COLUMNS).order("issued_on", { ascending: false }).order("created_at", { ascending: false }).order("id").range(all.length, all.length + 999);
    if (error?.code === "PGRST205") throw new Error("Bills are not switched on in Supabase yet. Run supabase/bills.sql in the SQL Editor, then refresh this page.");
    if (error) throw error;
    all.push(...(data as Bill[]));
    if (data.length < 1000) return all;
  }
}

export async function loadCompany(): Promise<Company | undefined> {
  const { data, error } = await supabase.from("company").select("data").maybeSingle();
  if (error) throw error;
  return data ? { ...NO_COMPANY, ...data.data } : undefined;
}
export async function saveCompany(data: Company) {
  const { error } = await supabase.from("company").upsert({ id: 1, data });
  if (error) throw error;
}

export async function loadServices(): Promise<Service[]> {
  const { data, error } = await supabase.from("services").select("id, name, details, unit, price, sac").order("name");
  if (error) throw error;
  return data;
}
/** A service with the same name is replaced. */
export async function saveService(s: Service, own: Service[]) {
  const row = { name: s.name.trim(), details: s.details.trim(), unit: s.unit, price: s.price, sac: s.sac };
  const id = s.id ?? own.find((o) => o.name.toLowerCase() === row.name.toLowerCase())?.id;
  const { error } = id ? await supabase.from("services").update(row).eq("id", id) : await supabase.from("services").insert(row);
  if (error) throw error.code === "23505" ? new Error("You already have a service with this name.") : error;
}
export async function deleteService(id: string) {
  const { error } = await supabase.from("services").delete().eq("id", id);
  if (error) throw error;
}

/** The database gives a new bill its number. */
export async function saveBill(b: Pick<Bill, "kind" | "issued_on" | "status" | "project_id" | "parent_id" | "total" | "data">, old?: Bill): Promise<Bill> {
  const { data, error } = old
    ? await supabase.from("bills").update({ ...b, rev: old.rev + 1 }).eq("id", old.id).eq("rev", old.rev).select(COLUMNS)
    : await supabase.from("bills").insert({ ...b, number: "" }).select(COLUMNS);
  if (error) throw error;
  if (!data.length) throw new Error("This was changed or deleted on another device. Refresh the page, then try again.");
  return data[0] as Bill;
}
export async function deleteBill(b: Bill) {
  const { error } = await supabase.from("bills").delete().eq("id", b.id);
  if (error) throw error.code === "23503" ? new Error(b.kind === "quote" ? "An invoice was made from this quotation, so it cannot be deleted." : "This invoice has a receipt. Delete the receipt first.") : error;
}

let kit: Promise<{ assets: BillAssets; fonts: Fonts }> | undefined;
/** Fonts and stamp, loaded once per visit. */
export function getBillKit() {
  return (kit ??= (async () => {
    const [regular, bold, stamp] = await Promise.all(["/fonts/Montserrat-Medium.ttf", "/fonts/Montserrat-Bold.ttf", "/letter/stamp.png"].map(load));
    const { PDFDocument } = await import("pdf-lib");
    return { assets: { regular, bold, stamp }, fonts: await embedFonts(await PDFDocument.create(), { regular, bold, letterhead: stamp }) };
  })().catch((e) => {
    kit = undefined; // allow a retry after a network failure
    throw e;
  }));
}
