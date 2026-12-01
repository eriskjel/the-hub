# Advent calendar

A private calendar at `/no/advent` (or `/en/advent`) for one account.
Door content lives in Supabase, never in this repo.

## Setup

Apply both advent migrations (`20261201090000_advent_calendar.sql` and
`20261201091000_advent_passcode_attempts.sql`) before deploying the web app.

Environment variables for the web app:

| Variable           | Required | What it does                                                                                                                                                                                                         |
| ------------------ | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ADVENT_RECIPIENT` | yes      | Her email or user id (comma-separated for several). Anyone else who isn't an admin gets a 404. An admin listed here is treated as an admin (passcode tries aren't recorded), so the recipient shouldn't be an admin. |
| `ADVENT_GREETING`  | no       | A line under the title, e.g. `Til deg ❤`                                                                                                                                                                            |
| `ADVENT_YEAR`      | no       | Which year's rows to show. Defaults to the current year in Oslo.                                                                                                                                                     |
| `ADVENT_TODAY`     | no       | Development only (`YYYY-MM-DD`): pretend it's another day to try later doors. Ignored in production.                                                                                                                 |

The header shows a 🎄 link to her in December, and to admins all year.

## Trying it locally

Point `apps/web/.env.local` at the dev Supabase project, run `supabase/dev/advent_sample.sql`
there (sample doors covering every door type), set `ADVENT_TODAY=2026-12-10` and run `pnpm dev`.

## Filling doors

Supabase dashboard → Table Editor → `advent_door`, one row per door:

| Column                   | Notes                                                                                                 |
| ------------------------ | ----------------------------------------------------------------------------------------------------- |
| `year`, `day`            | e.g. `2026`, `7`                                                                                      |
| `title`, `body`          | Line breaks in `body` are kept                                                                        |
| `image_path`             | Upload to the private `advent` storage bucket, then put the path, e.g. `2026/07.jpg`                  |
| `link_url`, `link_label` | Optional button (Spotify, booking, …)                                                                 |
| `unlock_at`              | Optional: not before this time, e.g. `2026-12-13 18:00 Europe/Oslo`. The door shows a live countdown. |
| `passcode`               | Optional: she needs this code (case-insensitive). Use a word, not a short PIN; she gets 25 tries.     |

A door with no row opens to "This door is empty … for now", so you can fill it in later.

How each door works:

- Doors open on their day (Oslo time). Nothing for a door is sent to the browser until it is open.
- Passcode doors record `passcode_opened_at` once she gets it right, and stay open everywhere after that. Each recipient guess reserves one of 25 attempts atomically, including the successful guess. To lock one again, clear `passcode_opened_at`. To reset her tries, set `passcode_attempts` to 0.

## Admin

Admins can open `/no/advent` too:

- You see what she sees. Tap a locked door to **open it for her now** (`force_open`), or close it again.
- If you try a passcode, the code is checked but nothing is recorded, so the door isn't used up for her.
- **Preview all** (`?preview=1`) shows every door's content, without changing anything for her.
