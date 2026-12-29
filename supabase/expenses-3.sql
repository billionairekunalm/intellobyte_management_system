-- Links a company expense to a client's project, so it counts as that project's cost. Run once, after expenses-2.sql and projects.sql.
begin;

alter table public.expenses
  add column project_id uuid references public.projects(id) on delete set null, -- deleting a project keeps its expenses
  add constraint expenses_project_is_company check (project_id is null or (personal_for is null and split = '[]'::jsonb));
create index expenses_project on public.expenses (project_id) where project_id is not null;

commit;
