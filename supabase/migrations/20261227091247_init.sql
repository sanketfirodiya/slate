-- Slate schema. A workspace is one account, so every row carries owner_id and
-- row-level security (RLS) is the authority on who may touch it.

-- Tables ---------------------------------------------------------------------

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid()
    references auth.users (id) on delete cascade,
  key text not null,
  name text not null,
  next_issue_number integer not null default 1,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint projects_key_format check (key ~ '^[A-Z][A-Z0-9]{1,4}$'),
  constraint projects_name_valid
    check (char_length(name) between 1 and 80 and name ~ '\S'),
  constraint projects_owner_key_unique unique (owner_id, key),
  constraint projects_id_owner_unique unique (id, owner_id)
);

create table public.issues (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  project_id uuid not null,
  number integer not null,
  title text not null,
  description text not null default '',
  status text not null default 'backlog',
  priority text not null default 'none',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint issues_title_valid
    check (char_length(title) between 1 and 200 and title ~ '\S'),
  constraint issues_description_length check (char_length(description) <= 10000),
  constraint issues_status_valid
    check (status in ('backlog', 'todo', 'in_progress', 'done')),
  constraint issues_priority_valid
    check (priority in ('none', 'low', 'medium', 'high', 'urgent')),
  constraint issues_project_number_unique unique (project_id, number),
  constraint issues_id_owner_unique unique (id, owner_id),
  constraint issues_project_owner_fkey foreign key (project_id, owner_id)
    references public.projects (id, owner_id) on delete cascade
);

create index issues_owner_created_idx
  on public.issues (owner_id, created_at desc);

create table public.labels (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid()
    references auth.users (id) on delete cascade,
  name text not null,
  color text not null default 'muted-foreground',
  created_at timestamptz not null default now(),
  constraint labels_name_valid
    check (char_length(name) between 1 and 40 and name ~ '\S'),
  -- Names of contrast-checked text tokens in src/app/globals.css.
  constraint labels_color_valid check (
    color in ('muted-foreground', 'link', 'destructive', 'in-progress', 'urgent')
  ),
  constraint labels_id_owner_unique unique (id, owner_id)
);

create unique index labels_owner_name_unique
  on public.labels (owner_id, lower(name));

-- The composite foreign keys make a link between two accounts impossible.
create table public.issue_labels (
  issue_id uuid not null,
  label_id uuid not null,
  owner_id uuid not null default auth.uid(),
  primary key (issue_id, label_id),
  constraint issue_labels_issue_owner_fkey foreign key (issue_id, owner_id)
    references public.issues (id, owner_id) on delete cascade,
  constraint issue_labels_label_owner_fkey foreign key (label_id, owner_id)
    references public.labels (id, owner_id) on delete cascade
);

create index issue_labels_label_idx on public.issue_labels (label_id);
create index issue_labels_owner_idx on public.issue_labels (owner_id);

-- Triggers -------------------------------------------------------------------

-- SECURITY DEFINER because clients cannot write next_issue_number. The row lock
-- taken by the update serializes concurrent creates, and with archiving.
create function public.assign_issue_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.projects
  set next_issue_number = next_issue_number + 1
  where id = new.project_id
    and owner_id = auth.uid()
    and archived_at is null
  returning next_issue_number - 1 into new.number;

  -- One message for missing, archived and foreign projects, so the response
  -- does not reveal whether another account's project exists.
  if not found then
    raise exception 'Project is not available for new issues'
      using errcode = 'insufficient_privilege';
  end if;

  return new;
end;
$$;

create trigger issues_assign_number
  before insert on public.issues
  for each row execute function public.assign_issue_number();

create function public.guard_project_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.archived_at is distinct from old.archived_at then
    if old.archived_at is not null then
      raise exception 'An archived project cannot be restored or re-archived'
        using errcode = 'check_violation';
    end if;
    new.archived_at := now();
  end if;

  -- Creating an issue bumps next_issue_number; that is not a project edit.
  if (new.name, new.archived_at) is distinct from (old.name, old.archived_at) then
    new.updated_at := now();
  end if;

  return new;
end;
$$;

create trigger projects_guard_update
  before update on public.projects
  for each row execute function public.guard_project_update();

create function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger issues_touch_updated_at
  before update on public.issues
  for each row
  when (old.* is distinct from new.*)
  execute function public.touch_updated_at();

-- Row-level security ---------------------------------------------------------

alter table public.projects enable row level security;
alter table public.issues enable row level security;
alter table public.labels enable row level security;
alter table public.issue_labels enable row level security;

create policy projects_select on public.projects
  for select to authenticated
  using (owner_id = (select auth.uid()));

create policy projects_insert on public.projects
  for insert to authenticated
  with check (owner_id = (select auth.uid()));

create policy projects_update on public.projects
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy issues_select on public.issues
  for select to authenticated
  using (owner_id = (select auth.uid()));

-- Archived projects are read-only through these policies, not through a delete
-- trigger, so that deleting an account can still cascade.
create policy issues_insert on public.issues
  for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and exists (
      select 1 from public.projects p
      where p.id = project_id
        and p.owner_id = (select auth.uid())
        and p.archived_at is null
    )
  );

create policy issues_update on public.issues
  for update to authenticated
  using (
    owner_id = (select auth.uid())
    and exists (
      select 1 from public.projects p
      where p.id = project_id
        and p.owner_id = (select auth.uid())
        and p.archived_at is null
    )
  )
  with check (owner_id = (select auth.uid()));

create policy issues_delete on public.issues
  for delete to authenticated
  using (
    owner_id = (select auth.uid())
    and exists (
      select 1 from public.projects p
      where p.id = project_id
        and p.owner_id = (select auth.uid())
        and p.archived_at is null
    )
  );

create policy labels_select on public.labels
  for select to authenticated
  using (owner_id = (select auth.uid()));

create policy labels_insert on public.labels
  for insert to authenticated
  with check (owner_id = (select auth.uid()));

create policy issue_labels_select on public.issue_labels
  for select to authenticated
  using (owner_id = (select auth.uid()));

create policy issue_labels_insert on public.issue_labels
  for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and exists (
      select 1
      from public.issues i
      join public.projects p on p.id = i.project_id
      where i.id = issue_id
        and i.owner_id = (select auth.uid())
        and p.archived_at is null
    )
  );

create policy issue_labels_delete on public.issue_labels
  for delete to authenticated
  using (
    owner_id = (select auth.uid())
    and exists (
      select 1
      from public.issues i
      join public.projects p on p.id = i.project_id
      where i.id = issue_id
        and i.owner_id = (select auth.uid())
        and p.archived_at is null
    )
  );

-- Client functions -----------------------------------------------------------

-- Creates an issue and its label links in one transaction.
create function public.create_issue(
  p_project_id uuid,
  p_title text,
  p_description text default '',
  p_status text default 'backlog',
  p_priority text default 'none',
  p_label_ids uuid[] default '{}'
)
returns public.issues
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_issue public.issues;
begin
  insert into public.issues (project_id, title, description, status, priority)
  values (p_project_id, p_title, p_description, p_status, p_priority)
  returning * into v_issue;

  insert into public.issue_labels (issue_id, label_id)
  select distinct v_issue.id, label_id
  from unnest(p_label_ids) as label_id;

  return v_issue;
end;
$$;

-- Adds the optional DEMO project. Refuses unless the workspace has no projects.
create function public.add_sample_data()
returns public.projects
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_project public.projects;
  v_bug uuid;
  v_feature uuid;
  v_docs uuid;
begin
  if exists (
    select 1 from public.projects where owner_id = (select auth.uid())
  ) then
    raise exception 'Sample data can only be added to an empty workspace'
      using errcode = 'raise_exception';
  end if;

  insert into public.projects (key, name)
  values ('DEMO', 'Sample project')
  returning * into v_project;

  insert into public.labels (name, color)
  values ('Bug', 'destructive'), ('Feature', 'link'), ('Docs', 'muted-foreground')
  on conflict (owner_id, lower(name)) do nothing;

  select id into v_bug from public.labels
  where owner_id = (select auth.uid()) and lower(name) = 'bug';
  select id into v_feature from public.labels
  where owner_id = (select auth.uid()) and lower(name) = 'feature';
  select id into v_docs from public.labels
  where owner_id = (select auth.uid()) and lower(name) = 'docs';

  perform public.create_issue(v_project.id, 'Explore the sample project',
    'Open an issue to edit its title, description, status, priority and labels.',
    'done', 'none', array[v_docs]);
  perform public.create_issue(v_project.id, 'Fix login redirect',
    'After signing in, users should return to the issues page.',
    'in_progress', 'urgent', array[v_bug]);
  perform public.create_issue(v_project.id, 'Add dark theme to the settings page',
    '', 'todo', 'medium', array[v_feature]);
  perform public.create_issue(v_project.id, 'Write the project README',
    'Cover local setup, tests and deployment.', 'todo', 'low', array[v_docs]);
  perform public.create_issue(v_project.id, 'Search misses titles with accents',
    '', 'backlog', 'high', array[v_bug, v_feature]);
  perform public.create_issue(v_project.id, 'Collect ideas for the next release',
    '', 'backlog', 'none');

  select * into v_project from public.projects where id = v_project.id;
  return v_project;
end;
$$;

-- Privileges -----------------------------------------------------------------
-- Supabase grants everything in public to API roles by default. Start from
-- nothing; owner_id, number, key changes and next_issue_number stay unwritable.

revoke all on table
  public.projects, public.issues, public.labels, public.issue_labels
  from public, anon, authenticated;

grant select on table
  public.projects, public.issues, public.labels, public.issue_labels
  to authenticated;

grant insert (key, name), update (name, archived_at)
  on table public.projects to authenticated;

grant insert (project_id, title, description, status, priority),
  update (title, description, status, priority),
  delete
  on table public.issues to authenticated;

grant insert (name, color) on table public.labels to authenticated;

grant insert (issue_id, label_id), delete
  on table public.issue_labels to authenticated;

revoke all on function
  public.assign_issue_number(),
  public.guard_project_update(),
  public.touch_updated_at(),
  public.create_issue(uuid, text, text, text, text, uuid[]),
  public.add_sample_data()
  from public, anon, authenticated;

grant execute on function
  public.create_issue(uuid, text, text, text, text, uuid[]),
  public.add_sample_data()
  to authenticated;
