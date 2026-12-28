-- Adds who handles a project, how the client pays, and the finish date. Run once, after projects.sql.
begin;

alter table public.projects
  add column handled_by text not null default '' check (length(handled_by) <= 100),
  add column plan text not null default 'full' check (plan in ('full', 'parts', 'open')), -- open: the client pays whenever they can
  add column finished_on date;
update public.projects set plan = 'parts' where jsonb_array_length(payments) > 1;

commit;
