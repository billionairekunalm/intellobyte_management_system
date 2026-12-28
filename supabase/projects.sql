-- Client projects. Paste into Supabase > SQL Editor and press Run, once. Needs schema.sql first.
begin;

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  client_name text not null default '' check (length(client_name) <= 100),
  client_phone text not null default '' check (length(client_phone) <= 30),
  link text not null default '' check (length(link) <= 500),
  status text not null default 'live' check (status in ('live', 'paused', 'done')),
  amount numeric(12,2) not null default 0 check (amount >= 0),
  ends_on date, -- approximate
  payments jsonb not null default '[]' check (jsonb_typeof(payments) = 'array'), -- [{amount, due_on, paid_on}]
  accounts uuid[] not null default '{}', -- logins attached by hand; the logins themselves stay encrypted in "accounts"
  notes text not null default '' check (length(notes) <= 5000),
  rev int not null default 1, -- goes up on each save, so two people cannot overwrite each other
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);
create unique index projects_name on public.projects (lower(name));

alter table public.projects enable row level security;
revoke all on public.projects from anon, authenticated;
grant select, insert, update, delete on public.projects to authenticated;
create policy "staff only" on public.projects for all to authenticated
  using (exists (select 1 from public.staff)) with check (exists (select 1 from public.staff));

commit;
