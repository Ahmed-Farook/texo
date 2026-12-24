-- texō: limits on cloud storage per account (v0.4.8)
-- Paste into Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Safe to run more than once, before or after updating the app. No note is changed or deleted.
--
-- Before: one account could fill all the storage, and then syncing would stop for everyone.
-- After: up to 25 MB a note, 100 MB an account. An account that is already over a limit keeps everything,
-- and can still edit its notes, make them smaller and delete them.
--
-- The result shows how much the biggest account uses now.

begin;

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

commit;

notify pgrst, 'reload schema';

select coalesce(round(max(account.bytes) / 1048576.0, 1), 0) as biggest_account_mb,
       coalesce(round(max(account.biggest_note) / 1048576.0, 1), 0) as biggest_note_mb
from (
  select sum(octet_length(content)) as bytes, max(octet_length(content)) as biggest_note
  from public.notes
  group by user_id
) account;
