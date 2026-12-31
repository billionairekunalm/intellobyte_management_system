import { cleanScan, PROMPT, SCHEMA } from "../../../lib/scan.ts";
import { isStaff, refuse } from "../../../lib/staff.ts";

export const maxDuration = 60;

// The first read every test screenshot correctly in 2 to 6 seconds. The bigger models are often overloaded, so they are only backups.
const MODELS = ["gemini-3.5-flash-lite", "gemini-helium", "gemini-4-hydrogen"];

/** Reads a payment screenshot. The Gemini key stays on the server; only signed-in staff can use it. */
export async function POST(request: Request) {
  if (!(await isStaff(request))) return refuse(401, "Please sign in again.");

  const key = process.env.GEMINI_API_KEY;
  if (!key) return refuse(503, "Reading screenshots is not switched on. Add GEMINI_API_KEY on the server.");
  const picture = Buffer.from(await request.arrayBuffer());
  if (!picture.length || picture.length > 4_000_000 || picture.readUInt16BE(0) !== 0xffd8) return refuse(400, "Send one JPEG picture under 4 MB.");

  const body = {
    store: false, // Google does not keep the request in its history
    input: [{ type: "text", text: PROMPT }, { type: "image", mime_type: "image/jpeg", data: picture.toString("base64") }],
    response_format: { type: "text", mime_type: "application/json", schema: SCHEMA },
  };
  for (const model of MODELS) {
    try {
      const r = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
        method: "POST",
        signal: AbortSignal.timeout(12_000),
        headers: { "content-type": "application/json", "x-goog-api-key": key, "api-revision": "2026-05-20" },
        body: JSON.stringify({ model, ...body }),
      });
      if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`);
      const steps = (await r.json()).steps as { type: string; content?: { type: string; text?: string }[] }[];
      const text = steps.filter((s) => s.type === "model_output").flatMap((s) => s.content ?? []).map((c) => c.text ?? "").join("");
      const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
      return Response.json(cleanScan(JSON.parse(text), today));
    } catch (e) {
      console.error(`scan: ${model} failed:`, e instanceof Error ? e.message : e);
    }
  }
  return refuse(502, "The screenshot reader is busy.");
}
