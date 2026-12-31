"use client";
import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { loadRoles, message, supabase } from "../lib/client.ts";
import type { Role } from "../lib/roles.ts";
import Accounts from "./accounts";
import Bills, { type Ask } from "./bills";
import Bulk from "./bulk";
import Expenses from "./expenses";
import Generator from "./generator";
import History from "./history";
import Home from "./home";
import { Icon, type IconName } from "./icons";
import Projects from "./projects";
import Renewals from "./renewals";
import SignIn, { Brand } from "./sign-in";
import { useVault } from "./vault";

const TABS = { home: "Home", projects: "Projects", bills: "Bills", renewals: "Renewals", expenses: "Expenses", accounts: "Vault", letter: "Create one", upload: "Upload many", history: "History" };
export type Tab = keyof typeof TABS;
const LETTERS: Tab[] = ["letter", "upload", "history"];
const MENU: { tab: Tab; label: string; icon: IconName }[] = [
  { tab: "home", label: "Home", icon: "home" }, { tab: "projects", label: "Projects", icon: "projects" }, { tab: "bills", label: "Bills", icon: "bills" }, { tab: "renewals", label: "Renewals", icon: "renewals" }, { tab: "expenses", label: "Expenses", icon: "expenses" },
  { tab: "accounts", label: "Vault", icon: "accounts" }, { tab: "letter", label: "Letters", icon: "letters" },
];

export default function Page() {
  const [user, setUser] = useState<User | null>();
  const [recovering, setRecovering] = useState(false);

  useEffect(() => {
    navigator.serviceWorker?.register("/sw.js").catch(() => {}); // only needed for sharing from the phone
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") setRecovering(true);
      setUser(session?.user ?? null);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  if (user === undefined) return <main className="center" aria-busy="true">Loading…</main>;
  if (!user || recovering) return <SignIn recovering={recovering} done={() => setRecovering(false)} />;
  return <Office key={user.id} email={user.email} />;
}

/** Everything behind the sign-in. Signing out removes it, and with it the open vault. */
function Office({ email }: { email?: string }) {
  const vault = useVault();
  const [roles, setRoles] = useState<Role[]>();
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>(() => {
    const asked = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("tab");
    return asked && asked in TABS ? (asked as Tab) : "home";
  });
  const [adding, setAdding] = useState<boolean | string>(false); // opens the expense form straight away; a string is the project it is for
  const [bills, setBills] = useState<{ seen: boolean; ask?: Ask }>({ seen: tab === "bills" }); // stays mounted after the first visit, so a half-filled bill is not lost
  const go = (t: Tab, add: boolean | string = false) => { setTab(t); setAdding(add); if (t === "bills") setBills({ seen: true, ask: typeof add === "string" ? { what: add } : undefined }); history.replaceState(null, "", `?tab=${t}`); window.scrollTo(0, 0); };

  async function refresh() {
    try {
      const { data, error } = await supabase.from("staff").select("user_id");
      if (error) throw error;
      setDenied(!data.length);
      if (data.length) setRoles(await loadRoles());
      setError("");
    } catch (e) {
      setError(message(e));
    }
  }
  useEffect(() => { refresh(); }, []);

  const letters = LETTERS.includes(tab);
  return (
    <div className="shell">
      <header className="top"><Brand /><button className="round" aria-label="Sign out" onClick={() => supabase.auth.signOut()}><Icon name="out" /></button></header>
      <nav className="menu" aria-label="Sections">
        <Brand />
        {MENU.map((m) => (
          <button key={m.tab} className={m.tab} aria-current={m.tab === tab || (m.tab === "letter" && letters) ? "page" : undefined} onClick={() => go(m.tab)}>
            <Icon name={m.icon} /><span>{m.label}</span>
          </button>
        ))}
        <button className="leave" onClick={() => supabase.auth.signOut()}><Icon name="out" /><span>Sign out</span></button>
      </nav>
      <main>
        {error && <p className="notice bad" role="alert">{error} <button className="link" onClick={refresh}>Try again</button></p>}
        {denied && <p className="notice bad" role="alert">{email} does not have access. Ask the owner to add this account.</p>}
        {roles && (
          <>
            {tab === "home" && <Home go={go} />}
            {tab === "projects" && <Projects vault={vault} go={go} />}
            {bills.seen && <div hidden={tab !== "bills"}><Bills active={tab === "bills"} ask={bills.ask} /></div>}
            {tab === "renewals" && <Renewals ask={adding} go={go} />}
            {tab === "expenses" && <Expenses adding={adding} />}
            {/* Hidden, not unmounted: switching tabs must not lose a half-filled form. */}
            <div hidden={tab !== "accounts"}><Accounts vault={vault} /></div>
            <div hidden={!letters} className="stack">
              <div className="switch" role="group" aria-label="Letters">
                {LETTERS.map((t) => <button key={t} aria-pressed={t === tab} onClick={() => go(t)}>{TABS[t]}</button>)}
              </div>
              <div hidden={tab !== "letter"}><Generator roles={roles} refresh={refresh} /></div>
              <div hidden={tab !== "upload"}><Bulk roles={roles} history={() => go("history")} /></div>
              {tab === "history" && <History />}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
