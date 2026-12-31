import { message, supabase } from "./client.ts";
import type { Renewal } from "./renewals.ts";

export async function loadRenewals(): Promise<Renewal[]> {
  // ponytail: one page of 1000, add paging like loadExpenses if there are ever more.
  const { data, error } = await supabase.from("renewals").select("id, rev, kind, name, own, project_id, client_name, client_phone, provider, notes, every, day, due_on, auto, price, cost, status, history").order("due_on").range(0, 999);
  if (error?.code === "PGRST205") throw new Error("Renewals are not switched on in Supabase yet. Run supabase/renewals.sql in the SQL Editor, then refresh this page.");
  if (error) throw error;
  return data as Renewal[];
}

/** Saves a new one, or changes `old`. It is not saved when someone else changed it in the meantime. */
export async function saveRenewal(r: Omit<Renewal, "id" | "rev">, old?: Renewal): Promise<Renewal> {
  const { kind, name, own, project_id, client_name, client_phone, provider, notes, every, day, due_on, auto, price, cost, status, history } = r;
  const row = { kind, name, own, project_id, client_name, client_phone, provider, notes, every, day, due_on, auto, price, cost, status, history };
  const { data, error } = old
    ? await supabase.from("renewals").update({ ...row, rev: old.rev + 1 }).eq("id", old.id).eq("rev", old.rev).select()
    : await supabase.from("renewals").insert(row).select();
  if (error) throw error;
  if (!data.length) throw new Error("This was changed or deleted on another device. Refresh the page, then try again.");
  return data[0] as Renewal;
}

export async function deleteRenewal(r: Renewal) {
  const { error } = await supabase.from("renewals").delete().eq("id", r.id);
  if (error) throw error;
}

/** Asks our server for the real end date of a domain or an SSL certificate. */
export async function findDate(kind: "domain" | "ssl", name: string): Promise<string> {
  const { data } = await supabase.auth.getSession();
  let r: Response;
  try { r = await fetch(`/api/expiry?${new URLSearchParams({ kind, name })}`, { headers: { authorization: `Bearer ${data.session?.access_token}` } }); }
  catch { throw new Error("You seem to be offline. Type the date yourself, or try again."); }
  const body = await r.json().catch(() => ({}));
  if (!r.ok || !body.date) throw new Error(message({ message: body.error ?? "The date could not be read now. Type it yourself, or try again." }));
  return body.date;
}
