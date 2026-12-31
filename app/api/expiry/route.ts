import { connect } from "node:tls";
import { hostName } from "../../../lib/renewals.ts";
import { isStaff, refuse } from "../../../lib/staff.ts";

export const maxDuration = 30;

/** The registry that looks after an ending like "com" or "in", from the official list. Some endings, like .io and .co, have none. */
async function registryOf(ending: string): Promise<string | undefined> {
  const r = await fetch("https://data.iana.org/rdap/dns.json", { signal: AbortSignal.timeout(8_000), next: { revalidate: 86_400 } }); // kept for a day
  if (!r.ok) throw new Error(`registry list answered ${r.status}`);
  return ((await r.json()).services as [string[], string[]][]).find(([endings]) => endings.includes(ending))?.[1].find((u) => u.startsWith("https:"));
}

/** The public registry's own expiry date of a domain. Undefined when the registry does not know it or does not say. */
async function domainDate(host: string): Promise<string | undefined> {
  const registry = await registryOf(host.split(".").at(-1)!);
  if (!registry) return;
  const r = await fetch(`${registry}domain/${host}`, { signal: AbortSignal.timeout(12_000), headers: { accept: "application/rdap+json" }, cache: "no-store" });
  if (r.status === 404 || r.status === 400) return;
  if (!r.ok) throw new Error(`registry answered ${r.status}`);
  const events = ((await r.json()).events ?? []) as { eventAction: string; eventDate: string }[];
  return events.find((e) => e.eventAction === "expiration")?.eventDate;
}

/** The end date of the certificate a website shows. It is read even when the certificate is already too old. */
const sslDate = (host: string) => new Promise<string>((done, fail) => {
  const socket = connect({ host, port: 443, servername: host, rejectUnauthorized: false, timeout: 10_000 }, () => {
    const end = socket.getPeerCertificate().valid_to;
    socket.destroy();
    done(end);
  });
  socket.on("error", fail);
  socket.on("timeout", () => socket.destroy(new Error("no answer")));
});

/** Finds when a domain or an SSL certificate ends. Only signed-in staff can use it, and it gives back only a date. */
export async function GET(request: Request) {
  if (!(await isStaff(request))) return refuse(401, "Please sign in again.");
  const q = new URL(request.url).searchParams, host = hostName(q.get("name") ?? "");
  if (!host) return refuse(400, "The name should look like example.com.");
  try {
    const found = q.get("kind") === "ssl" ? await sslDate(host) : await domainDate(host);
    const date = new Date(found ?? "");
    if (Number.isNaN(+date)) return refuse(404, `No date was found for ${host}. Check the spelling, or type the date yourself.`);
    return Response.json({ date: date.toISOString().slice(0, 10) });
  } catch (e) {
    console.error(`expiry: ${host} failed:`, e instanceof Error ? e.message : e);
    return refuse(502, `The date of ${host} could not be read now. Try again, or type it yourself.`);
  }
}
