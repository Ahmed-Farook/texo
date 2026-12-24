-- texō: limits on shared links (v0.4.7)
-- Paste into Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Safe to run more than once, before or after updating the app. No shared note is changed or deleted,
-- and every existing link keeps working.
--
-- Before: anyone could store notes of any size here without an account.
-- After: only signed-in people can, up to 5 MB a note, 25 MB and 300 links an account.

begin;

-- 1. Only signed-in people can create a short link
drop policy if exists "Anyone can create shared notes" on public.shared_notes;
drop policy if exists "Users can create their own shared notes" on public.shared_notes;
create policy "Users can create their own shared notes"
  on public.shared_notes
  for insert
  to authenticated
  with check (user_id = (select auth.uid()));

-- 2. A link can be updated by its owner, but not handed to someone else
drop policy if exists "Users can update their own shared notes" on public.shared_notes;
create policy "Users can update their own shared notes"
  on public.shared_notes
  for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- 3. Size limits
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

commit;

notify pgrst, 'reload schema';
