-- Supabase Schema for Apple Notes Cross-Platform Sync
-- Paste this script into your Supabase Dashboard: SQL Editor -> New query -> Run

-- 1. Create Folders Table
create table if not exists public.folders (
  id text not null,
  name text not null,
  icon text,
  is_system boolean default false,
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  created_at timestamptz default now(),
  updated_at bigint not null,
  primary key (user_id, id)
);

-- 2. Create Notes Table
create table if not exists public.notes (
  id text not null,
  title text default '',
  content text default '',
  plain_text_preview text default '',
  folder_id text default 'default',
  is_pinned boolean default false,
  is_trash boolean default false,
  created_at bigint not null,
  updated_at bigint not null,
  server_updated_at bigint,
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  primary key (user_id, id)
);

-- Server-assigned change time (lets apps fetch only what changed, independent of device clocks)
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

-- Server clock so apps can correct for wrong device clocks
create or replace function public.server_time_ms()
returns bigint
language sql
stable
as $$
  select (extract(epoch from clock_timestamp()) * 1000)::bigint;
$$;
grant execute on function public.server_time_ms() to anon, authenticated;

-- 3. Enable Row Level Security (RLS)
alter table public.folders enable row level security;
alter table public.notes enable row level security;

-- Drop existing policies if any
drop policy if exists "Users can manage their own folders" on public.folders;
drop policy if exists "Users can manage their own notes" on public.notes;

-- 4. Create Policies so users only see & edit their own data
create policy "Users can manage their own folders"
  on public.folders
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can manage their own notes"
  on public.notes
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Limits, so one account can't fill the storage everyone shares
create or replace function public.limit_notes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  mb constant bigint := 1024 * 1024;
  new_size bigint := octet_length(new.id) + octet_length(coalesce(new.folder_id, '')) + octet_length(coalesce(new.title, ''))
    + octet_length(coalesce(new.content, '')) + octet_length(coalesce(new.plain_text_preview, ''));
  old_size bigint;
  other_notes bigint;
  other_size bigint;
begin
  -- Saving an existing note also arrives as an insert first, so look the note up
  select octet_length(n.id) + octet_length(coalesce(n.folder_id, '')) + octet_length(coalesce(n.title, ''))
      + octet_length(coalesce(n.content, '')) + octet_length(coalesce(n.plain_text_preview, ''))
    into old_size
    from public.notes n
    where n.user_id = new.user_id and n.id = new.id;
  if new_size <= old_size then
    return new;
  end if;
  if new_size > 25 * mb then
    raise exception 'This note is too big for the cloud' using errcode = 'P0001', hint = 'note_too_big';
  end if;
  -- One at a time per account, so many requests at once can't slip past the limit
  perform pg_advisory_xact_lock(hashtextextended('texo_notes:' || new.user_id::text, 0));
  select count(*), coalesce(sum(octet_length(n.id) + octet_length(coalesce(n.folder_id, ''))
      + octet_length(coalesce(n.title, '')) + octet_length(coalesce(n.content, ''))
      + octet_length(coalesce(n.plain_text_preview, ''))), 0)
    into other_notes, other_size
    from public.notes n
    where n.user_id = new.user_id and n.id <> new.id;
  -- Small notes, and the marks left by deleted ones, still fit when the pictures don't
  if (old_size is null and other_notes >= 20000) or (new_size > 4096 and other_size + new_size > 100 * mb) then
    raise exception 'The cloud storage of this account is full' using errcode = 'P0001', hint = 'cloud_full';
  end if;
  return new;
end;
$$;

create or replace function public.limit_folders()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if octet_length(new.id) + octet_length(new.name) + octet_length(coalesce(new.icon, '')) > 16384 then
    raise exception 'This folder name is too long' using errcode = 'P0001', hint = 'folder_too_big';
  end if;
  if not exists (select 1 from public.folders f where f.user_id = new.user_id and f.id = new.id) then
    perform pg_advisory_xact_lock(hashtextextended('texo_folders:' || new.user_id::text, 0));
    if (select count(*) from public.folders f where f.user_id = new.user_id) >= 1000 then
      raise exception 'Too many folders' using errcode = 'P0001', hint = 'too_many_folders';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.limit_notes() from public;
revoke all on function public.limit_folders() from public;

drop trigger if exists limit_notes on public.notes;
create trigger limit_notes
  before insert or update on public.notes
  for each row execute function public.limit_notes();

drop trigger if exists limit_folders on public.folders;
create trigger limit_folders
  before insert or update on public.folders
  for each row execute function public.limit_folders();

-- 5. Enable Realtime WebSockets for Notes & Folders
alter publication supabase_realtime add table public.folders;
alter publication supabase_realtime add table public.notes;

-- 6. Function to allow authenticated users to permanently delete their own account from auth.users
-- This allows user self-deletion from the app without exposing service_role keys.
create or replace function public.delete_user()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  curr_user_id uuid;
begin
  -- Get the ID of the calling authenticated user
  curr_user_id := auth.uid();

  if curr_user_id is null then
    raise exception 'Not authenticated';
  end if;

  -- 1. Explicitly delete user notes and folders
  delete from public.notes where user_id = curr_user_id;
  delete from public.folders where user_id = curr_user_id;

  -- 2. Delete the user record from auth.users
  delete from auth.users where id = curr_user_id;
end;
$$;

-- Grant execution to authenticated users only
revoke all on function public.delete_user() from public;
grant execute on function public.delete_user() to authenticated;

-- 7. Create Shared Notes Table for short shareable slugs (texo-notes.vercel.app/s/<slug>)
create table if not exists public.shared_notes (
  slug text primary key,
  title text default '',
  content text default '',
  strokes text,
  user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz default now()
);

alter table public.shared_notes enable row level security;

-- 1. Nobody can list shared notes any more, except the ones they shared themselves
drop policy if exists "Anyone can read shared notes" on public.shared_notes;
drop policy if exists "Users can read their own shared notes" on public.shared_notes;
create policy "Users can read their own shared notes"
  on public.shared_notes
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- 2. Opening a link: returns one note, and only for its exact code
create or replace function public.get_shared_note(p_slug text)
returns table (title text, content text, strokes text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.title, s.content, s.strokes
  from public.shared_notes s
  where s.slug = p_slug
  limit 1;
$$;

revoke all on function public.get_shared_note(text) from public;
grant execute on function public.get_shared_note(text) to anon, authenticated;

-- 3. People can remove what they shared
drop policy if exists "Users can delete their own shared notes" on public.shared_notes;
create policy "Users can delete their own shared notes"
  on public.shared_notes
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- 4. Only signed-in people can create a short link
drop policy if exists "Anyone can create shared notes" on public.shared_notes;
drop policy if exists "Users can create their own shared notes" on public.shared_notes;
create policy "Users can create their own shared notes"
  on public.shared_notes
  for insert
  to authenticated
  with check (user_id = (select auth.uid()));

-- 5. A link can be updated by its owner, but not handed to someone else
drop policy if exists "Users can update their own shared notes" on public.shared_notes;
create policy "Users can update their own shared notes"
  on public.shared_notes
  for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- 6. Size limits
create or replace function public.limit_shared_notes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_size bigint := octet_length(coalesce(new.title, '')) + octet_length(coalesce(new.content, ''))
    + octet_length(coalesce(new.strokes, ''));
  other_links bigint;
  other_size bigint;
begin
  -- An account being deleted, or an admin's own change: nothing is added
  if new.user_id is null then
    return new;
  end if;
  if new_size > 5 * 1024 * 1024 or length(new.slug) > 64 then
    raise exception 'This note is too big to share' using errcode = 'P0001', hint = 'share_too_big';
  end if;
  -- One at a time per account, so many requests at once can't slip past the limit
  perform pg_advisory_xact_lock(hashtextextended('texo_share:' || new.user_id::text, 0));
  select count(*), coalesce(sum(coalesce(pg_column_size(s.title), 0) + coalesce(pg_column_size(s.content), 0)
    + coalesce(pg_column_size(s.strokes), 0)), 0)
    into other_links, other_size
    from public.shared_notes s
    where s.user_id = new.user_id and s.slug <> new.slug;
  if other_links >= 300 or other_size + new_size > 25 * 1024 * 1024 then
    raise exception 'Too many shared notes' using errcode = 'P0001', hint = 'share_limit';
  end if;
  return new;
end;
$$;

revoke all on function public.limit_shared_notes() from public;

drop trigger if exists limit_shared_notes on public.shared_notes;
create trigger limit_shared_notes
  before insert or update on public.shared_notes
  for each row execute function public.limit_shared_notes();

create index if not exists shared_notes_user_id_idx on public.shared_notes (user_id);
