# Advent calendar

A private calendar at `/no/advent` (or `/en/advent`) for one account.
Door content lives in Supabase, never in this repo.

## Setup

Merging this feature into `main` triggers the **Apply Supabase migrations**
GitHub Actions workflow. It runs `supabase db push` against the production project,
including both advent migrations (`20261201090000_advent_calendar.sql` and
`20261201091000_advent_passcode_attempts.sql`). Pushing the feature branch does not
apply production migrations. Normally, no manual SQL is needed: check that the
workflow succeeds after merge. It depends on the repository secrets
`SUPABASE_ACCESS_TOKEN` and `SUPABASE_PROJECT_REF_PROD`.

The migration workflow does not coordinate the Vercel deployment. Confirm both
migrations have succeeded before using the production calendar; if the web app
deploys first, the calendar cannot load until its database tables exist.
Never run `supabase/dev/advent_sample.sql` against production.

Environment variables for the web app:

| Variable           | Required | What it does                                                                                                                                                                                                         |
| ------------------ | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ADVENT_RECIPIENT` | yes      | Her email or user id (comma-separated for several). Anyone else who isn't an admin gets a 404. An admin listed here is treated as an admin (passcode tries aren't recorded), so the recipient shouldn't be an admin. |
| `ADVENT_GREETING`  | no       | A line under the title, e.g. `Til deg ❤`                                                                                                                                                                            |
| `ADVENT_YEAR`      | no       | Which year's rows to show. Defaults to the current year in Oslo.                                                                                                                                                     |
| `ADVENT_TODAY`     | no       | Development only (`YYYY-MM-DD`): pretend it's another day to try later doors. Ignored in production.                                                                                                                 |

The header shows a 🎄 link to her in December, and to admins all year.

For Vercel, add `ADVENT_RECIPIENT` to the **Production** environment, using her
existing Supabase account's email or user id. Optionally set `ADVENT_GREETING`
to a personal greeting. Leave `ADVENT_YEAR` unset to use the current Oslo year,
and leave `ADVENT_TODAY` unset. Keep the existing production
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and
`SUPABASE_SERVICE_ROLE_KEY` pointing to the production project. Deploy or redeploy
after changing environment variables so the deployment receives them.

## Trying it locally

Point `apps/web/.env.local` at the dev Supabase project, run `supabase/dev/advent_sample.sql`
there (sample doors covering every door type), set `ADVENT_TODAY=2026-12-10` and run `pnpm dev`.
Remove `ADVENT_TODAY` afterwards to return to the real date. That sample override
shows 14 days until Christmas Eve; December 1 should show 23.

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

For the first door in 2026, add a row with `year = 2026`, `day = 1`, and the
`title` and `body` you want her to see. Leave `unlock_at` and `passcode` null and
`force_open` false for a normal door that opens automatically on December 1 in
Oslo. Images and links are optional. Migrations create the table and private
image bucket, but do not create any personal door content. Content changes in
Supabase appear on the next page refresh without a web deployment.

How each door works:

- Doors open on their day (Oslo time). Nothing for a door is sent to the browser until it is open.
- Passcode doors record `passcode_opened_at` once she gets it right, and stay open everywhere after that. Each recipient guess reserves one of 25 attempts atomically, including the successful guess. To lock one again, clear `passcode_opened_at`. To reset her tries, set `passcode_attempts` to 0.

## Admin

Admins can open `/no/advent` too:

- You see what she sees. Tap a locked door to **open it for her now** (`force_open`), or close it again.
- If you try a passcode, the code is checked but nothing is recorded, so the door isn't used up for her.
- **Preview all** (`?preview=1`) shows every door's content, without changing anything for her.
