-- ===========================================================================
-- Recurring todos/events & multi-day events — schema + sync RPC update.
-- Run once in the Supabase SQL editor (Dashboard > SQL > New query).
-- It is idempotent: safe to re-run.
--
-- RUN THIS BEFORE DEPLOYING the updated app: /api/sync/pull and
-- /api/sync/push read/write these columns and public.recurring_todos.
-- ===========================================================================

-- 1. todos.recurring_id (links spawned todos back to their recurring rule)
alter table public.todos add column if not exists recurring_id uuid;

-- 2. events: multi-day end_date + recurrence rule + skipped occurrence dates
alter table public.events add column if not exists end_date date;
alter table public.events add column if not exists recurrence jsonb;
alter table public.events add column if not exists excluded_dates jsonb not null default '[]'::jsonb;

-- 3. recurring_todos: synced recurring todo rules
create table if not exists public.recurring_todos (
  id                  uuid primary key,
  user_id             uuid not null references public.users(id) on delete cascade,
  text                text not null default '',
  priority            text,
  blocker_text        text,
  recurrence          jsonb not null,
  start_date          date not null,
  assign_date         boolean not null default true,
  skip_if_open        boolean not null default true,
  last_generated_date date,
  paused              boolean not null default false,
  created_at          bigint not null,
  updated_at          bigint not null,
  deleted             boolean not null default false,
  synced_at           timestamptz not null default now()
);
create index if not exists recurring_todos_user_synced_idx
  on public.recurring_todos(user_id, synced_at);

alter table public.recurring_todos enable row level security;

-- 4. Replace 5-arg sync_push_records with 6-arg version (adds p_recurring_todos
--    and the new columns on todos/events with key-presence guards).
drop function if exists public.sync_push_records(uuid, jsonb, jsonb, jsonb, jsonb);

create or replace function public.sync_push_records(
  p_user_id         uuid,
  p_todos           jsonb default '[]'::jsonb,
  p_events          jsonb default '[]'::jsonb,
  p_notes           jsonb default '[]'::jsonb,
  p_folders         jsonb default '[]'::jsonb,
  p_recurring_todos jsonb default '[]'::jsonb
) returns jsonb
language plpgsql as $$
declare r jsonb;
begin
  for r in select * from jsonb_array_elements(p_folders) loop
    insert into public.folders (id, user_id, name, parent_id, sort_order, created_at, updated_at, deleted)
    values ((r->>'id')::uuid, p_user_id, coalesce(r->>'name',''),
            nullif(r->>'parentId','')::uuid,
            coalesce((r->>'sortOrder')::double precision, 0),
            (r->>'createdAt')::bigint, (r->>'updatedAt')::bigint,
            coalesce((r->>'deleted')::boolean, false))
    on conflict (id) do update
      set name = excluded.name, parent_id = excluded.parent_id,
          sort_order = excluded.sort_order,
          updated_at = excluded.updated_at, deleted = excluded.deleted,
          synced_at = now()
      where excluded.updated_at > folders.updated_at;
  end loop;

  for r in select * from jsonb_array_elements(p_recurring_todos) loop
    insert into public.recurring_todos (
      id, user_id, text, priority, blocker_text, recurrence, start_date,
      assign_date, skip_if_open, last_generated_date, paused,
      created_at, updated_at, deleted
    )
    values (
      (r->>'id')::uuid, p_user_id, coalesce(r->>'text',''),
      case when r->>'priority' in ('high','low','external') then r->>'priority' end,
      nullif(r->>'blockerText',''),
      coalesce(r->'recurrence', '{}'::jsonb),
      (r->>'startDate')::date,
      coalesce((r->>'assignDate')::boolean, true),
      coalesce((r->>'skipIfOpen')::boolean, true),
      nullif(r->>'lastGeneratedDate','')::date,
      coalesce((r->>'paused')::boolean, false),
      (r->>'createdAt')::bigint, (r->>'updatedAt')::bigint,
      coalesce((r->>'deleted')::boolean, false)
    )
    on conflict (id) do update
      set text = excluded.text, priority = excluded.priority,
          blocker_text = excluded.blocker_text, recurrence = excluded.recurrence,
          start_date = excluded.start_date, assign_date = excluded.assign_date,
          skip_if_open = excluded.skip_if_open,
          last_generated_date = excluded.last_generated_date,
          paused = excluded.paused,
          updated_at = excluded.updated_at, deleted = excluded.deleted,
          synced_at = now()
      where excluded.updated_at > recurring_todos.updated_at;
  end loop;

  for r in select * from jsonb_array_elements(p_todos) loop
    insert into public.todos (id, user_id, text, completed, completed_at, date, blocker_id,
                              blocker_text, priority, sort_order, recurring_id,
                              created_at, updated_at, deleted)
    values ((r->>'id')::uuid, p_user_id, coalesce(r->>'text',''),
            coalesce((r->>'completed')::boolean, false),
            (r->>'completedAt')::bigint,
            nullif(r->>'date','')::date,
            nullif(r->>'blockerId','')::uuid,
            nullif(r->>'blockerText',''),
            case when r->>'priority' in ('high','low','external') then r->>'priority' end,
            coalesce((r->>'sortOrder')::double precision, 0),
            nullif(r->>'recurringId','')::uuid,
            (r->>'createdAt')::bigint, (r->>'updatedAt')::bigint,
            coalesce((r->>'deleted')::boolean, false))
    on conflict (id) do update
      set text = excluded.text, completed = excluded.completed,
          completed_at = excluded.completed_at, date = excluded.date,
          blocker_id = excluded.blocker_id, sort_order = excluded.sort_order,
          blocker_text = case when r ? 'blockerText'
                              then excluded.blocker_text else todos.blocker_text end,
          priority = case when r ? 'priority'
                           then excluded.priority else todos.priority end,
          recurring_id = case when r ? 'recurringId'
                              then excluded.recurring_id else todos.recurring_id end,
          updated_at = excluded.updated_at, deleted = excluded.deleted,
          synced_at = now()
      where excluded.updated_at > todos.updated_at;
  end loop;

  for r in select * from jsonb_array_elements(p_events) loop
    insert into public.events (id, user_id, title, description, date, end_date, all_day,
                               start_min, end_min, location, source, external_id,
                               recurrence, excluded_dates, created_at, updated_at, deleted)
    values ((r->>'id')::uuid, p_user_id, coalesce(r->>'title',''), coalesce(r->>'description',''),
            nullif(r->>'date','')::date,
            nullif(r->>'endDate','')::date,
            coalesce((r->>'allDay')::boolean, false),
            (r->>'startMin')::int, (r->>'endMin')::int,
            nullif(r->>'location',''),
            coalesce(r->>'source','manual'), nullif(r->>'externalId',''),
            case when r->'recurrence' is null or r->'recurrence' = 'null'::jsonb
                 then null else r->'recurrence' end,
            coalesce(r->'excludedDates', '[]'::jsonb),
            (r->>'createdAt')::bigint, (r->>'updatedAt')::bigint,
            coalesce((r->>'deleted')::boolean, false))
    on conflict (id) do update
      set title = excluded.title, description = excluded.description,
          date = excluded.date,
          end_date = case when r ? 'endDate' then excluded.end_date else events.end_date end,
          all_day = excluded.all_day,
          start_min = excluded.start_min, end_min = excluded.end_min,
          location = excluded.location, source = excluded.source,
          external_id = excluded.external_id,
          recurrence = case when r ? 'recurrence' then excluded.recurrence else events.recurrence end,
          excluded_dates = case when r ? 'excludedDates'
                                then excluded.excluded_dates else events.excluded_dates end,
          updated_at = excluded.updated_at, deleted = excluded.deleted,
          synced_at = now()
      where excluded.updated_at > events.updated_at;
  end loop;

  for r in select * from jsonb_array_elements(p_notes) loop
    insert into public.notes (id, user_id, folder_id, title, content, date, sort_order,
                              created_at, updated_at, deleted)
    values ((r->>'id')::uuid, p_user_id, nullif(r->>'folderId','')::uuid,
            coalesce(r->>'title',''), coalesce(r->'content', '{}'::jsonb),
            nullif(r->>'date','')::date,
            coalesce((r->>'sortOrder')::double precision, 0),
            (r->>'createdAt')::bigint, (r->>'updatedAt')::bigint,
            coalesce((r->>'deleted')::boolean, false))
    on conflict (id) do update
      set folder_id = excluded.folder_id, title = excluded.title,
          content = excluded.content, date = excluded.date,
          sort_order = excluded.sort_order,
          updated_at = excluded.updated_at, deleted = excluded.deleted,
          synced_at = now()
      where excluded.updated_at > notes.updated_at;
  end loop;

  return jsonb_build_object('ok', true);
end $$;

revoke execute on function public.sync_push_records(uuid, jsonb, jsonb, jsonb, jsonb, jsonb)
  from anon, authenticated;
