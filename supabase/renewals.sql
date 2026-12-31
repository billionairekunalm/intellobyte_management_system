-- Domains, hosting, SSL, maintenance and subscriptions, with the date each is due. Paste into Supabase > SQL Editor and press Run, once. Needs projects.sql first.
begin;

create table public.renewals (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('domain', 'hosting', 'ssl', 'maintenance', 'subscription', 'other')),
  name text not null check (length(trim(name)) between 1 and 120),
  own boolean not null default false, -- the company's own, not a client's
  project_id uuid references public.projects(id) on delete set null,
  client_name text not null default '' check (length(client_name) <= 120),
  client_phone text not null default '' check (length(client_phone) <= 30),
  provider text not null default '' check (length(provider) <= 100),
  notes text not null default '' check (length(notes) <= 2000),
  every int not null check (every between 1 and 120), -- months
  day int not null check (day between 1 and 31), -- so that 31 January comes back to 31 March after February
  due_on date not null,
  auto boolean not null default false, -- the provider takes the money by itself
  price numeric(12,2) check (price > 0), -- what the client pays us each time
  cost numeric(12,2) check (cost > 0), -- what we pay each time
  status text not null default 'active' check (status in ('active', 'stopped')),
  history jsonb not null default '[]' check (jsonb_typeof(history) = 'array'), -- [{due_on, day, on, cost, price}], newest first
  rev int not null default 1, -- goes up on each save, so two people cannot overwrite each other
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  check (case when own then project_id is null and price is null else length(trim(client_name)) > 0 end)
);

alter table public.renewals enable row level security;
revoke all on public.renewals from anon, authenticated;
grant select, insert, update, delete on public.renewals to authenticated;
create policy "staff only" on public.renewals for all to authenticated
  using (exists (select 1 from public.staff)) with check (exists (select 1 from public.staff));

commit;
