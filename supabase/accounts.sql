-- Accounts vault. Paste into Supabase > SQL Editor and press Run, once. Needs schema.sql first.
-- Everything in by_password, by_recovery and data is encrypted in the browser. The database never sees a real password.
begin;

create table public.vault (
  id int primary key default 1 check (id = 1), -- one vault for the company
  by_password text not null check (length(by_password) < 1000), -- the vault's key, locked with the vault password
  by_recovery text not null check (length(by_recovery) < 1000) -- the same key, locked with the recovery code
);

create table public.accounts (
  id uuid primary key,
  data text not null check (length(data) between 1 and 200000),
  rev int not null default 1, -- goes up on each save, so two people cannot overwrite each other
  created_at timestamptz not null default now()
);

alter table public.vault enable row level security;
alter table public.accounts enable row level security;
revoke all on public.vault, public.accounts from anon, authenticated;
grant select, insert, update on public.vault to authenticated; -- no delete: losing this row loses every account
grant select, insert, update, delete on public.accounts to authenticated;

create policy "staff only" on public.vault for all to authenticated
  using (exists (select 1 from public.staff)) with check (exists (select 1 from public.staff));
create policy "staff only" on public.accounts for all to authenticated
  using (exists (select 1 from public.staff)) with check (exists (select 1 from public.staff));

commit;
