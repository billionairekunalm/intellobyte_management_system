"use client";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/client.ts";
import { describe, searchRoles, type Role } from "../lib/roles.ts";

const unique = (a: string[]) => [...new Set(a.filter(Boolean))];
const NONE: Role = { department: "", sub: "", title: "", description: "" };

export default function RolePicker({ roles, value, pick }: { roles: Role[]; value: Role; pick: (r: Role) => void }) {
  const [query, setQuery] = useState("");
  const [used, setUsed] = useState<string[]>([]); // most offices write letters for the same few roles
  const found = useMemo(() => searchRoles(roles, query), [roles, query]);
  const choose = (r: Role) => { pick(r); setQuery(""); };
  const pool = roles.filter((r) => (!value.department || r.department === value.department) && (!value.sub || r.sub === value.sub));

  useEffect(() => {
    supabase.from("letters").select("role_title").order("created_at", { ascending: false }).limit(50)
      .then(({ data }) => setUsed(unique((data ?? []).map((l) => l.role_title))));
  }, []);
  const recent = used.flatMap((t) => roles.find((r) => r.title === t) ?? []).slice(0, 4);

  function addNew() {
    const title = query.trim().replace(/\s+/g, " ");
    choose({
      title,
      department: value.department || "Other",
      sub: value.sub || "Custom roles",
      description: describe(
        `${title} responsibilities, industry tools, professional communication, documentation, teamwork, and problem-solving`,
        "completing assigned tasks, researching relevant topics, preparing documents, maintaining records, and supporting day-to-day team activities",
        "team members and mentors to understand requirements, share progress, and contribute to high-quality results",
      ),
    });
  }

  if (value.title) return (
    <div className="picked">
      <div><b>{value.title}</b><small>{value.department}, {value.sub}</small></div>
      <button type="button" onClick={() => pick(NONE)}>Change</button>
    </div>
  );
  return (
    <>
      <div className="search" onKeyDown={(e) => { if (e.key === "Escape") setQuery(""); }}>
        <label>Search {roles.length} roles
          <input type="search" value={query} placeholder="Try developer, PCB, HR, SEO…" autoComplete="off" maxLength={80} enterKeyHint="done"
            onFocus={(e) => {
              // On a phone, move the box to the top once the keyboard is up, so the results have room.
              const box = e.currentTarget;
              if (matchMedia("(max-width: 860px)").matches) setTimeout(() => box.closest(".search")?.scrollIntoView({ block: "start", behavior: "smooth" }), 250);
            }}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (found[0]) choose(found[0]); } }} />
        </label>
        {query.trim() && (
          <ul className="results">
            {found.map((r) => (
              <li key={r.title}><button type="button" onClick={() => choose(r)}>{r.title}<small>{r.department}, {r.sub}</small></button></li>
            ))}
            <li><button type="button" onClick={addNew}>Add “{query.trim()}” as a new role<small>You can edit its description afterwards</small></button></li>
          </ul>
        )}
      </div>
      {recent.length > 0 && <div className="chips" role="group" aria-label="Used recently"><span className="hint">Used recently</span>{recent.map((r) => <button type="button" key={r.title} onClick={() => choose(r)}>{r.title}</button>)}</div>}
      <details>
        <summary>Or choose by department</summary>
        <div className="browse">
          <label>Department
            <select value={value.department} onChange={(e) => pick({ ...NONE, department: e.target.value })}>
              <option value="">All departments</option>
              {unique([...roles.map((r) => r.department), value.department]).map((d) => <option key={d}>{d}</option>)}
            </select>
          </label>
          {value.department && (
            <label>Sub-department
              <select value={value.sub} onChange={(e) => pick({ ...NONE, department: value.department, sub: e.target.value })}>
                <option value="">All sub-departments</option>
                {unique([...roles.filter((r) => r.department === value.department).map((r) => r.sub), value.sub]).map((s) => <option key={s}>{s}</option>)}
              </select>
            </label>
          )}
          <label>Internship role
            <select value="" onChange={(e) => { const r = roles.find((r) => r.title === e.target.value); if (r) pick(r); }}>
              <option value="">Choose from {pool.length} roles</option>
              {pool.map((r) => <option key={r.title}>{r.title}</option>)}
            </select>
          </label>
        </div>
      </details>
    </>
  );
}
