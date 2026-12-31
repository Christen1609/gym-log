-- Daily count of voice clips per person: the cost guard for speech-to-text.
-- Audio itself is never stored; only this number is.
--
-- The count is bumped by bump_voice_usage(cap) over PostgREST, security definer
-- and pinned to auth.uid() so a caller can only ever count against themselves.
-- It stops climbing one past the cap, which is enough to say "over the limit".
-- Rows go when the account goes (on delete cascade).

create table if not exists gymlog.voice_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null default ((now() at time zone 'utc')::date),
  count int not null default 0,
  primary key (user_id, day)
);

alter table gymlog.voice_usage enable row level security;

drop policy if exists "own voice usage" on gymlog.voice_usage;
create policy "own voice usage" on gymlog.voice_usage
  for select using (auth.uid() = user_id);

create or replace function gymlog.bump_voice_usage(cap int)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  n int;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  insert into gymlog.voice_usage (user_id, day, count)
  values (uid, (now() at time zone 'utc')::date, 1)
  on conflict (user_id, day)
  do update set count = least(gymlog.voice_usage.count + 1, cap + 1)
  returning count into n;

  return n;
end;
$$;

revoke execute on function gymlog.bump_voice_usage(int) from public, anon;
grant execute on function gymlog.bump_voice_usage(int) to authenticated;

notify pgrst, 'reload schema';
