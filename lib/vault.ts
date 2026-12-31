// Encryption for the Vault tab. It all runs in the browser: the server only ever stores sealed text.
// A random key seals every account. That key is itself sealed twice: with the vault password and with the recovery code.

export type Account = {
  service: string; email: string; via: string; password: string; project: string; url: string; notes: string;
  keys: { name: string; value: string }[];
};
export type Locks = { by_password: string; by_recovery: string };

const ROUNDS = 600_000; // OWASP's figure for PBKDF2-SHA256; slows down password guessing
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 characters, none that look alike
const bytes = (s: string) => new TextEncoder().encode(s);
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const pack = (b: Uint8Array) => btoa(Array.from(b, (n) => String.fromCharCode(n)).join(""));
const unpack = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

const aes = (raw: Uint8Array<ArrayBuffer>) => crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);

/** The label ties sealed text to its place, so one account's data cannot be swapped into another. */
export async function seal(key: CryptoKey, text: string, label: string) {
  const iv = random(12);
  const box = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: bytes(label) }, key, bytes(text)));
  return `${pack(iv)}.${pack(box)}`;
}
export async function unseal(key: CryptoKey, sealed: string, label: string) {
  const [iv, box] = sealed.split(".").map(unpack);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: bytes(label) }, key, box));
}

/** The same lock for a whole file. The first 12 bytes are the random start value. */
export async function sealFile(key: CryptoKey, file: ArrayBuffer, label: string) {
  const iv = random(12);
  const box = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: bytes(label) }, key, file));
  const out = new Uint8Array(12 + box.length);
  out.set(iv);
  out.set(box, 12);
  return out;
}
export const unsealFile = (key: CryptoKey, sealed: ArrayBuffer, label: string) =>
  crypto.subtle.decrypt({ name: "AES-GCM", iv: sealed.slice(0, 12), additionalData: bytes(label) }, key, sealed.slice(12));

async function stretch(secret: string, salt: Uint8Array<ArrayBuffer>) {
  const base = await crypto.subtle.importKey("raw", bytes(secret.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ROUNDS }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function lock(raw: Uint8Array, secret: string, label: string) {
  const salt = random(16);
  return `${pack(salt)}.${await seal(await stretch(secret, salt), pack(raw), label)}`;
}
async function unlock(locked: string, secret: string, label: string) {
  const dot = locked.indexOf(".");
  return unpack(await unseal(await stretch(secret, unpack(locked.slice(0, dot))), locked.slice(dot + 1), label));
}

const pick = (n: number, from: string) => {
  // Bytes past the last full set are thrown away, so every character is equally likely.
  let s = "";
  while (s.length < n) for (const b of random(n)) if (s.length < n && b < 256 - (256 % from.length)) s += from[b % from.length];
  return s;
};
export const strongPassword = () => {
  const all = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%*-_";
  for (;;) {
    const s = pick(20, all);
    if (/[a-z]/.test(s) && /[A-Z]/.test(s) && /\d/.test(s) && /[^\w]/.test(s)) return s;
  }
};

/** Locks the vault's key with a new password and a new recovery code. Without `raw` it starts a new vault. */
export async function setLocks(password: string, raw: Uint8Array<ArrayBuffer> = random(32)) {
  const code = pick(24, LETTERS);
  const [by_password, by_recovery, key] = await Promise.all([lock(raw, password, "password"), lock(raw, code, "recovery"), aes(raw)]);
  return { locks: { by_password, by_recovery } as Locks, code: code.match(/.{4}/g)!.join("-"), key };
}

/** Takes the vault password or the recovery code. */
export async function openVault(locks: Locks, secret: string) {
  const code = secret.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const raw = await unlock(locks.by_password, secret, "password")
    .catch(() => (code.length === 24 ? unlock(locks.by_recovery, code, "recovery") : Promise.reject()))
    .catch(() => { throw new Error("That vault password is not right."); });
  return { raw, key: await aes(raw) };
}

/* ---------- lists ---------- */

/** Services with their sign-in pages. Any other name can be typed too. */
export const SERVICES: Record<string, string> = {
  Supabase: "https://supabase.com/dashboard", Vercel: "https://vercel.com/login", GitHub: "https://github.com/login",
  "Google / Gmail": "https://accounts.google.com", "Gemini API": "https://aistudio.google.com/apikey", Cloudflare: "https://dash.cloudflare.com/login",
  Hostinger: "https://hpanel.hostinger.com", GoDaddy: "https://sso.godaddy.com", Razorpay: "https://dashboard.razorpay.com",
};

/** Only web addresses: a saved link must never be able to run code. */
export function webLink(url: string): string | undefined {
  const s = url.trim();
  if (!s) return;
  try {
    const u = new URL(/^[a-z][a-z\d+.-]*:/i.test(s) && !/^[^/]+:\d/.test(s) ? s : `https://${s}`);
    return /^https?:$/.test(u.protocol) ? u.href : undefined;
  } catch { return; }
}

export type GroupBy = "email" | "service" | "project";

export function findAccounts<T extends Account>(list: T[], query: string, by: GroupBy): [string, T[]][] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const groups = new Map<string, { title: string; list: T[] }>();
  for (const a of list) {
    const text = [a.service, a.email, a.via, a.project, a.url, a.notes, ...a.keys.map((k) => k.name)].join(" ").toLowerCase();
    if (!words.every((w) => text.includes(w))) continue;
    const id = a[by].toLowerCase(); // "Me@x.com" and "me@x.com" are the same
    if (!groups.has(id)) groups.set(id, { title: a[by] || `No ${by}`, list: [] });
    groups.get(id)!.list.push(a);
  }
  const sorted = [...groups].sort(([a], [b]) => (a ? (b ? a.localeCompare(b) : -1) : 1));
  return sorted.map(([, g]) => [g.title, g.list.sort((a, b) => a.service.localeCompare(b.service) || a.email.localeCompare(b.email))]);
}

/* ---------- documents ---------- */

/** `id` is the file's name in the "documents" bucket. The real name is only in here, sealed. */
export type DocFile = { id: string; name: string; type: string; size: number };
export type Doc = { kind: string; name: string; owner: string; number: string; notes: string; files: DocFile[] };

export const COMPANY_OWNER = "Company";
export const MAX_FILE = 25 * 1024 * 1024; // also the bucket's limit in documents.sql

/** What a document can be, with the name of the number printed on it. */
export const KINDS: Record<string, string> = {
  "PAN card": "PAN number", "Aadhaar card": "Aadhaar number", "GST certificate": "GST number", "Certificate of incorporation": "CIN or registration number",
  "Partnership deed": "", "Udyam (MSME) certificate": "Udyam number", "Shop Act licence": "Licence number", "TAN letter": "TAN",
  "Bank document": "Account number", "Income tax return": "Acknowledgement number", "Agreement or contract": "", Passport: "Passport number",
  "Driving licence": "Licence number", "Signature or stamp": "", Photo: "", Other: "",
};

export const fileSize = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/** What the app may show on its own page. Anything else (a web page, say) could run code, so it can only be downloaded. */
export const viewAs = (type: string) => (/^image\/(jpeg|png|webp|gif|avif)$/.test(type) ? "picture" : type === "application/pdf" ? "pdf" : undefined);

/** One group per owner, the company first. */
export function findDocuments<T extends Doc>(list: T[], query: string): [string, T[]][] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const groups = new Map<string, T[]>();
  for (const d of [...list].sort((a, b) => a.name.localeCompare(b.name))) {
    const text = [d.kind, d.name, d.owner, d.number, d.notes, ...d.files.map((f) => f.name)].join(" ").toLowerCase();
    if (words.every((w) => text.includes(w))) groups.set(d.owner, [...(groups.get(d.owner) ?? []), d]);
  }
  return [...groups].sort(([a], [b]) => Number(b === COMPANY_OWNER) - Number(a === COMPANY_OWNER) || a.localeCompare(b));
}
