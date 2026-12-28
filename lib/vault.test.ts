import { test } from "node:test";
import assert from "node:assert/strict";
import { findAccounts, openVault, seal, setLocks, strongPassword, unseal, webLink, type Account } from "./vault.ts";

const account = (a: Partial<Account>): Account => ({ service: "", email: "", via: "", password: "", project: "", url: "", notes: "", keys: [], ...a });

test("vault opens with the password or recovery code, and nothing else", async () => {
  const { locks, code, key } = await setLocks("correct horse 1");
  const secret = "pä₹s ".repeat(9000); // long and not plain English
  const sealed = await seal(key, secret, "id-1");
  assert.ok(!sealed.includes("pä₹s") && !JSON.stringify(locks).includes(code));
  assert.notEqual(sealed, await seal(key, secret, "id-1"));

  assert.equal(await unseal((await openVault(locks, "correct horse 1")).key, sealed, "id-1"), secret);
  assert.equal(await unseal((await openVault(locks, ` ${code.toLowerCase()} `)).key, sealed, "id-1"), secret);
  await assert.rejects(openVault(locks, "correct horse 2"), /not right/);
  await assert.rejects(openVault(locks, "A".repeat(24)), /not right/);
  await assert.rejects(unseal(key, sealed, "id-2")); // moved to another account
  await assert.rejects(unseal(key, sealed.slice(0, -8) + "AAAAAAA=", "id-1")); // tampered

  // A new password keeps the accounts and stops the old password and code.
  const next = await setLocks("another one 22", (await openVault(locks, code)).raw);
  assert.equal(await unseal((await openVault(next.locks, "another one 22")).key, sealed, "id-1"), secret);
  await assert.rejects(openVault(next.locks, "correct horse 1"));
  await assert.rejects(openVault(next.locks, code));
});

test("strong passwords", () => {
  const all = new Set(Array.from({ length: 200 }, strongPassword));
  assert.equal(all.size, 200);
  for (const p of all) assert.match(p, /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{20}$/);
});

test("links", () => {
  assert.equal(webLink("vercel.com/login"), "https://vercel.com/login");
  assert.equal(webLink("localhost:8233"), "https://localhost:8233/");
  assert.equal(webLink("http://localhost:8233"), "http://localhost:8233/");
  for (const s of ["", "javascript:alert(1)", " JavaScript:alert(1)", "data:text/html,x", "not a link"]) assert.equal(webLink(s), undefined, s);
});

test("finding accounts", () => {
  const list = [
    account({ service: "Vercel", email: "a@x.com", project: "Clinic" }), account({ service: "GitHub", email: "A@x.com", password: "hunter2" }),
    account({ service: "Supabase", email: "", keys: [{ name: "Service key", value: "zzz" }] }),
  ];
  const names = (q: string, by: "email" | "service" | "project") => findAccounts(list, q, by).map(([t, l]) => [t, l.map((a) => a.service)]);
  assert.deepEqual(names("", "email"), [["a@x.com", ["GitHub", "Vercel"]], ["No email", ["Supabase"]]]);
  assert.deepEqual(names("VERCEL clinic", "project"), [["Clinic", ["Vercel"]]]);
  assert.deepEqual(names("service key", "service"), [["Supabase", ["Supabase"]]]);
  assert.deepEqual(names("hunter2", "email"), []); // secrets are not searched
});
