-- Split expenses, and money moved between accounts. Run once, after expenses.sql.
begin;

-- The company's own bank account, at most one. It keeps company money apart from money between people.
alter table public.partners add column is_company boolean not null default false;
create unique index partners_one_company on public.partners (is_company) where is_company;
update public.partners set is_company = true
  where name ~* '(company|current|business|intellobyte)'
    and (select count(*) from public.partners where name ~* '(company|current|business|intellobyte)') = 1;

-- Each person's part, like [{"id": partner, "amount": 500}]. Empty when the expense is not split.
create function public.split_is_right(split jsonb, amount numeric) returns boolean language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(split) <> 'array' then false when split = '[]'::jsonb then true else (
    select count(*) >= 2 and count(distinct s ->> 'id') = count(*) and min((s ->> 'amount')::numeric) > 0 and sum((s ->> 'amount')::numeric) = amount
    from jsonb_array_elements(split) s) end
$$;
alter table public.expenses
  add column split jsonb not null default '[]',
  add constraint expenses_split_adds_up check (coalesce(public.split_is_right(split, amount), false)),
  add constraint expenses_split_or_one check (split = '[]'::jsonb or personal_for is null);

create table public.transfers (
  id uuid primary key default gen_random_uuid(),
  amount numeric(12,2) not null check (amount > 0),
  moved_on date not null,
  from_id uuid not null references public.partners(id),
  to_id uuid not null references public.partners(id),
  note text not null default '' check (length(note) <= 300),
  to_keep boolean not null default false, -- salary, profit or a gift: nobody has to give it back
  receipt text,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  check (from_id <> to_id)
);
alter table public.transfers enable row level security;
revoke all on public.transfers from anon, authenticated;
grant select, insert, update, delete on public.transfers to authenticated;
create policy "staff only" on public.transfers for all to authenticated
  using (exists (select 1 from public.staff)) with check (exists (select 1 from public.staff));

commit;
