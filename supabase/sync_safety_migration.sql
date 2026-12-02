-- texō sync safety migration (v0.2.91)
-- Paste into Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Safe to run more than once. The app keeps working before and after it is applied.
--
-- 1. Note / folder ids become unique PER USER instead of globally, so two accounts can both have
--    e.g. the built-in "note-welcome" note or the "work" folder (previously the second upload was
--    rejected and the note stayed stuck on one device).
-- 2. Every write gets a server-assigned `server_updated_at`, so apps can fetch only what changed
--    since their last sync without trusting device clocks.
-- 3. `server_time_ms()` lets apps measure how far their clock is off from the server's.

begin;

-- Refuse to continue if any legacy rows have no owner (they would break the new primary key).
do $$
begin
  if exists (select 1 from public.notes where user_id is null) then
    raise exception 'public.notes has rows with NULL user_id; assign or remove them before migrating';
  end if;
  if exists (select 1 from public.folders where user_id is null) then
    raise exception 'public.folders has rows with NULL user_id; assign or remove them before migrating';
  end if;
end $$;

-- 1. Per-user primary keys ---------------------------------------------------------------------
alter table public.notes alter column user_id set not null;
alter table public.folders alter column user_id set not null;

alter table public.notes drop constraint if exists notes_pkey;
alter table public.notes add constraint notes_pkey primary key (user_id, id);

alter table public.folders drop constraint if exists folders_pkey;
alter table public.folders add constraint folders_pkey primary key (user_id, id);

-- 2. Server-assigned change timestamp ----------------------------------------------------------
alter table public.notes add column if not exists server_updated_at bigint;
update public.notes
  set server_updated_at = (extract(epoch from clock_timestamp()) * 1000)::bigint
  where server_updated_at is null;

create or replace function public.set_server_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.server_updated_at := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  return new;
end;
$$;

drop trigger if exists notes_set_server_updated_at on public.notes;
create trigger notes_set_server_updated_at
  before insert or update on public.notes
  for each row execute function public.set_server_updated_at();

create index if not exists notes_user_server_updated_idx
  on public.notes (user_id, server_updated_at);

-- 3. Server clock for apps ----------------------------------------------------------------------
create or replace function public.server_time_ms()
returns bigint
language sql
stable
as $$
  select (extract(epoch from clock_timestamp()) * 1000)::bigint;
$$;

revoke all on function public.server_time_ms() from public;
grant execute on function public.server_time_ms() to anon, authenticated;

commit;
