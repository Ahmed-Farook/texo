-- texō: shared notes can only be opened with their link (v0.2.99)
-- Paste into Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Safe to run more than once. No shared note is changed or deleted, and existing links keep working
-- once the web app is on v0.2.99 or later.
--
-- Before: anyone could list every shared note. After: a note is only returned for its exact link.

begin;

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

-- 3. Sharing still works without an account, but not in someone else's name
drop policy if exists "Anyone can create shared notes" on public.shared_notes;
create policy "Anyone can create shared notes"
  on public.shared_notes
  for insert
  with check (user_id is null or user_id = (select auth.uid()));

-- 4. People can remove what they shared
drop policy if exists "Users can delete their own shared notes" on public.shared_notes;
create policy "Users can delete their own shared notes"
  on public.shared_notes
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

commit;

notify pgrst, 'reload schema';
