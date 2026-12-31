import { SUPABASE_KEY, SUPABASE_URL } from "./config.ts";

export const refuse = (status: number, error: string) => Response.json({ error }, { status });

/** On the server: true when the request comes from someone who is signed in and on the staff list. */
export async function isStaff(request: Request): Promise<boolean> {
  const authorization = request.headers.get("authorization");
  if (!authorization) return false;
  const staff = await fetch(`${SUPABASE_URL}/rest/v1/staff?select=user_id`, { headers: { apikey: SUPABASE_KEY, authorization }, cache: "no-store" });
  return staff.ok && (await staff.json()).length > 0;
}
