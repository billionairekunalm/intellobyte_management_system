-- Documents in the vault. Paste into Supabase > SQL Editor and press Run, once. Needs accounts.sql first.
-- Names, numbers and the files themselves are encrypted in the browser, with the same key as the logins.
begin;

create table public.documents (
  id uuid primary key,
  data text not null check (length(data) between 1 and 200000), -- includes the list of its files in the "documents" bucket
  rev int not null default 1, -- goes up on each save, so two people cannot overwrite each other
  created_at timestamptz not null default now()
);
alter table public.documents enable row level security;
revoke all on public.documents from anon, authenticated;
grant select, insert, update, delete on public.documents to authenticated;
create policy "staff only" on public.documents for all to authenticated
  using (exists (select 1 from public.staff)) with check (exists (select 1 from public.staff));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('documents', 'documents', false, 26214500, array['application/octet-stream']); -- 25 MB plus the lock's own bytes
create policy "staff documents" on storage.objects for all to authenticated
  using (bucket_id = 'documents' and exists (select 1 from public.staff))
  with check (bucket_id = 'documents' and exists (select 1 from public.staff));

commit;
