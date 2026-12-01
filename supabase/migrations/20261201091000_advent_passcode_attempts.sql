-- Reserve each recipient guess atomically, before checking the code.
-- UPDATE locks the row and rechecks the limit after concurrent updates.
-- The final successful guess also counts as an attempt. Admin previews skip this RPC.
create or replace function public.advent_take_passcode_attempt(p_year int, p_day int)
returns int
language sql
volatile
security invoker
set search_path = ''
as $$
  update public.advent_door
     set passcode_attempts = passcode_attempts + 1
   where year = p_year
     and day = p_day
     and passcode_attempts < 25
  returning passcode_attempts;
$$;

revoke all on function public.advent_take_passcode_attempt(int, int) from public, anon, authenticated;
grant execute on function public.advent_take_passcode_attempt(int, int) to service_role;
