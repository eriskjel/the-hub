-- Advent calendar: one row per door. Content is written by hand in the
-- Supabase Table Editor, so it never lives in the repo.
--
-- No RLS policies on purpose: only the service role (used by the Next.js
-- server after it has checked who is signed in and the date) can read the table. The browser
-- never gets the content of a door before that door has unlocked.

create table if not exists public.advent_door (
  year       int  not null,
  day        int  not null check (day between 1 and 24),
  title      text not null default '',
  body       text not null default '',
  -- Path of an image in the private `advent` storage bucket, e.g. '2026/01.jpg'
  image_path text,
  link_url   text,
  link_label text,
  -- Optional: the door stays shut until this moment, even on its day
  -- (e.g. '2026-12-13 18:00 Europe/Oslo'). Shows a countdown on the door.
  unlock_at  timestamptz,
  -- Optional: the door only opens with this code (checked on the server).
  -- Use a word, not a short PIN. Once opened it stays open.
  passcode            text,
  passcode_opened_at  timestamptz,
  passcode_attempts   int not null default 0,
  -- Set by an admin from the calendar page: opens the door right away,
  -- skipping the date, the timer and the passcode.
  force_open boolean not null default false,
  primary key (year, day)
);

alter table public.advent_door enable row level security;
revoke all on table public.advent_door from anon, authenticated;
grant all on table public.advent_door to service_role;

-- Private bucket for door images. The server hands out short-lived signed
-- URLs, and only for doors that have unlocked.
-- Storage tables come from Supabase's storage service, so a bare Postgres
-- (like the CI test database) doesn't have them; skip the bucket there.
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public)
    values ('advent', 'advent', false)
    on conflict (id) do nothing;
  end if;
end $$;
