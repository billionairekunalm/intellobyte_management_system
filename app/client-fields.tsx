import { NO_CLIENT, STATES, type Bill, type Client } from "../lib/bills.ts";
import type { Project } from "../lib/projects.ts";
import { clientOptions } from "./date-tile";
import { Pick } from "./pickers";

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
export const stateOptions = Object.entries(STATES).map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));

/** A project's client, with the address and GST number from the last bill for them. */
export function clientOf(p: Pick<Project, "id" | "name" | "client_name" | "client_phone">, bills: Bill[]): Client {
  const name = p.client_name || p.name, last = bills.find((b) => b.project_id === p.id) ?? bills.find((b) => same(b.data.client.name, name));
  return { ...NO_CLIENT, name, phone: p.client_phone, ...last?.data.client };
}

export default function ClientFields({ client, project, projects, bills, change }: { client: Client; project: string; projects: Project[]; bills: Bill[]; change: (c: Client, project: string) => void }) {
  const others = bills.filter((b, i) => !b.project_id && bills.findIndex((x) => same(x.data.client.name, b.data.client.name)) === i && !projects.some((p) => same(p.client_name || p.name, b.data.client.name)));
  const set = (k: keyof Client) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const value = k === "gstin" ? e.target.value.toUpperCase().replace(/\s/g, "") : e.target.value;
    // The first two digits of a GST number are the state.
    change({ ...client, [k]: value, ...(k === "gstin" && STATES[value.slice(0, 2)] ? { state: value.slice(0, 2) } : {}) }, project);
  };
  return (
    <>
      {(projects.length > 0 || others.length > 0) && (
        <Pick label="Choose a client you already have" value={project || (others.some((b) => same(b.data.client.name, client.name)) ? `c${client.name}` : "")} none="No client matches. Type the details below."
          onChange={(v) => {
            const p = projects.find((x) => x.id === v), b = others.find((x) => `c${x.data.client.name}` === v);
            change(p ? clientOf(p, bills) : b ? b.data.client : NO_CLIENT, p?.id ?? "");
          }}
          options={[{ value: "", label: "New client" }, ...clientOptions(projects), ...others.map((b) => ({ value: `c${b.data.client.name}`, label: b.data.client.name, group: "From earlier bills", colour: "peri" }))]} />
      )}
      <div className="two">
        <label>Client or company name<input name="client" value={client.name} maxLength={120} autoComplete="off" onChange={set("name")} /></label>
        <label>Contact person (optional)<input value={client.person} maxLength={100} autoComplete="off" onChange={set("person")} /></label>
        <label>Phone (optional)<input inputMode="tel" value={client.phone} maxLength={30} autoComplete="off" onChange={set("phone")} /></label>
        <label>Email (optional)<input type="email" value={client.email} maxLength={200} autoComplete="off" onChange={set("email")} /></label>
      </div>
      <label>Address (optional)<textarea className="plain" rows={2} value={client.address} maxLength={400} onChange={set("address")} /></label>
      <div className="two">
        <label>Client’s GST number (optional)<input value={client.gstin} maxLength={15} autoCapitalize="characters" autoComplete="off" spellCheck={false} onChange={set("gstin")} /></label>
        <Pick label="State" value={client.state} onChange={(state) => change({ ...client, state }, project)} options={stateOptions} />
      </div>
    </>
  );
}
