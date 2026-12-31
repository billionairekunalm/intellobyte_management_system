-- Quotations, invoices and receipts. Paste into Supabase > SQL Editor and press Run, once. Needs projects.sql first.
begin;

create table public.company ( -- what is printed on every bill
  id int primary key default 1 check (id = 1),
  data jsonb not null check (jsonb_typeof(data) = 'object' and length(data::text) < 20000)
);

create table public.services ( -- own services and prices; the app also suggests some without a price
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  details text not null default '' check (length(details) <= 1500),
  unit text not null default 'project' check (length(unit) <= 20),
  price numeric(12,2) check (price >= 0),
  sac text not null default '' check (length(sac) <= 8)
);
create unique index services_name on public.services (lower(name));

create table public.bills (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('quote', 'invoice', 'receipt')),
  issued_on date not null,
  fy text not null, -- financial year, like 26-27. This and the next two are filled by the trigger below
  seq int not null,
  number text not null unique check (length(number) <= 16), -- the GST limit
  status text not null default 'open' check (status in ('open', 'accepted', 'declined', 'cancelled')),
  project_id uuid references public.projects(id) on delete set null,
  parent_id uuid references public.bills(id), -- the quotation of an invoice, or the invoice of a receipt
  total numeric(14,2) not null check (total > 0),
  data jsonb not null check (jsonb_typeof(data) = 'object' and length(data::text) < 200000), -- company, client, services and terms as they were printed
  rev int not null default 1, -- goes up on each save, so two people cannot overwrite each other
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  unique (kind, fy, seq)
);
create index bills_parent on public.bills (parent_id);

-- Numbers run 001, 002, 003 in each financial year (April to March), without gaps, even when two people save together.
create function public.number_bill() returns trigger language plpgsql set search_path = '' as $$
declare
  y int := extract(year from new.issued_on - interval '3 months');
  year text := lpad((y % 100)::text, 2, '0') || '-' || lpad(((y + 1) % 100)::text, 2, '0');
  first int;
begin
  if tg_op = 'UPDATE' then
    if new.kind <> old.kind or year <> old.fy then
      raise exception 'The date must stay in the same financial year (April to March), because the number belongs to that year.';
    end if;
    new.fy := old.fy; new.seq := old.seq; new.number := old.number;
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('bill' || new.kind));
  select max(seq) + 1 into new.seq from public.bills where kind = new.kind and fy = year;
  if new.seq is null then
    -- The very first invoice can continue the numbers used before this app.
    if new.kind = 'invoice' and not exists (select 1 from public.bills where kind = 'invoice') then
      select nullif(regexp_replace(data->>'first_invoice', '\D', '', 'g'), '')::int into first from public.company;
    end if;
    new.seq := greatest(coalesce(first, 1), 1);
  end if;
  new.fy := year;
  new.number := (case new.kind when 'quote' then 'QT/' when 'invoice' then 'INV/' else 'RCT/' end) || year || '/' || lpad(new.seq::text, greatest(3, length(new.seq::text)), '0');
  return new;
end $$;
create trigger number_bill before insert or update on public.bills for each row execute function public.number_bill();

-- Only the newest invoice or receipt can be deleted. Older ones are cancelled, so no number ever goes missing.
create function public.keep_numbers() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.kind <> 'quote' and exists (select 1 from public.bills where kind = old.kind and (fy > old.fy or fy = old.fy and seq > old.seq)) then
    raise exception 'Only the newest one can be deleted. Cancel this one instead, so its number stays in your records.';
  end if;
  return old;
end $$;
create trigger keep_numbers before delete on public.bills for each row execute function public.keep_numbers();

alter table public.company enable row level security;
alter table public.services enable row level security;
alter table public.bills enable row level security;
revoke all on public.company, public.services, public.bills from anon, authenticated;
grant select, insert, update on public.company to authenticated;
grant select, insert, update, delete on public.services, public.bills to authenticated;
create policy "staff only" on public.company for all to authenticated
  using (exists (select 1 from public.staff)) with check (exists (select 1 from public.staff));
create policy "staff only" on public.services for all to authenticated
  using (exists (select 1 from public.staff)) with check (exists (select 1 from public.staff));
create policy "staff only" on public.bills for all to authenticated
  using (exists (select 1 from public.staff)) with check (exists (select 1 from public.staff));

commit;
