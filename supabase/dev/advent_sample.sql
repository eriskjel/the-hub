-- Sample advent doors for the DEV project only. Never run against prod.
-- Pair with ADVENT_TODAY=2026-12-10 in apps/web/.env.local, so doors 1–10
-- count as "arrived". Safe to re-run: it resets these doors to a clean state.
--
--  1  plain text + link          6  normal (big door)
--  2  long text                  7  timed: opens 3 minutes after you run this
--  3  passcode "nisse"           9  timed: tomorrow 18:00 (long countdown)
--  4  passcode "pepperkake"     10  "today" (glowing)
--  5, 8  no row → "empty"       12  future, but force-opened by admin
--                               15  future with content (must NOT show up)

insert into public.advent_door
  (year, day, title, body, link_url, link_label, unlock_at, passcode,
   passcode_opened_at, passcode_attempts, force_open)
values
  (2026, 1, 'Første luke!', E'God morgen, du ❤\nI dag starter nedtellingen.',
     'https://open.spotify.com', 'Dagens sang', null, null, null, 0, false),
  (2026, 2, 'Et lengre brev',
     E'Lorem ipsum dolor sit amet, consectetur adipiscing elit.\n\nSed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.\n\nKlem!',
     null, null, null, null, null, 0, false),
  (2026, 3, 'Du fant passordet!', 'Denne åpnet vi sammen.',
     null, null, null, 'nisse', null, 0, false),
  (2026, 4, 'Pepperkakebaking', 'Vi baker i kveld 🍪',
     null, null, null, 'Pepperkake', null, 0, false),
  (2026, 6, 'Stor luke', 'Store luker kan ha store overraskelser.',
     null, null, null, null, null, 0, false),
  (2026, 7, 'Tidsluke', 'Denne kunne ikke åpnes før nå.',
     null, null, now() + interval '3 minutes', null, null, 0, false),
  (2026, 9, 'Kveldsluke', 'Åpnes klokka seks.',
     null, null, (current_date + 1 + time '18:00') at time zone 'Europe/Oslo', null, null, 0, false),
  (2026, 10, 'Dagens luke', 'Dette er luka for «i dag».',
     null, null, null, null, null, 0, false),
  (2026, 12, 'Åpnet tidlig', 'Admin låste opp denne før tiden.',
     null, null, null, null, null, 0, true),
  (2026, 15, 'HEMMELIG', 'Hvis du ser dette i nettleseren, lekker noe.',
     null, null, null, null, null, 0, false)
on conflict (year, day) do update set
  title = excluded.title,
  body = excluded.body,
  link_url = excluded.link_url,
  link_label = excluded.link_label,
  unlock_at = excluded.unlock_at,
  passcode = excluded.passcode,
  passcode_opened_at = null,
  passcode_attempts = 0,
  force_open = excluded.force_open;

-- Doors 5 and 8 stay empty on purpose.
delete from public.advent_door where year = 2026 and day in (5, 8);
