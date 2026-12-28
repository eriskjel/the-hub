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

While the calendar is in season, the header shows a 🎄 link to her in December, and to admins all year.

## Closing for the season

`ADVENT_IN_SEASON` in `apps/web/src/lib/advent/constants.ts` turns the calendar on
and off; changes take effect on deploy. When it is `false`, she gets a 404, passcodes
are refused and the header link is hidden for everyone. Admins can still use
`/no/advent` and **Admin → Julekalender**, so next year's doors can be prepared.
Doors and images in Supabase are kept.

To reopen, set it to `true` and deploy.

## Production environment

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

Use **Admin → Julekalender** (`/no/admin/advent`). It lists all 24 doors and
what she sees for each one. **Edit** a door to set:

- Title and text (line breaks are kept)
- Image: uploaded straight to the private `advent` bucket as `2026/07-<id>.jpg`
- Button: optional text and http(s) link (Spotify, booking, …)
- Not before: optional Oslo time. The door shows a live countdown until then.
- Passcode: optional. She needs this code (case-insensitive). Use a word, not a short PIN; she gets 25 tries.

Saving publishes content and lock settings. It never records an opening, consumes
a passcode attempt or changes the manual override. Changing a timer or passcode
can affect whether she can open the door.
If she can already open the door, the editor warns you that saving changes what
she sees right away. A door with no content opens to "This door is empty … for
now", so you can fill it in later. Changes appear on her next page refresh,
without a deployment.

The Table Editor (`advent_door`) still works for anything the page doesn't cover.
An `image_path` set by hand there (e.g. `2026/07.jpg`) is kept when you save from the page.
If the door was saved in another tab (or changed in the Table Editor) since you opened
the editor, Save is refused and asks you to reload; your draft stays on screen so you can
copy it first. Saving a new image publishes a copy under a fresh name. Images uploaded
from the page that no door uses are deleted after seven days, on a later visit to the
admin overview or an upload; hand-set paths and images a door uses are never deleted.

How each door works:

- Doors open on their day (Oslo time). Nothing for a door is sent to the browser until it is open.
- Passcode doors record `passcode_opened_at` once she gets it right, and stay open everywhere after that. Each recipient guess reserves one of 25 attempts atomically, including the successful guess. Lock one again or reset her tries from the door's admin page.

## Admin

Testing never opens a door for her:

- On `/no/advent`, tapping any door as admin is a **test**. Locked and timed doors
  show their content when you ask, and passcode doors check the code without
  recording anything. Every test shows a banner saying her calendar doesn't change.
- **Test this door** in the editor previews the current form without saving or leaving
  the page. It skips the calendar date, lets you rehearse the timer and passcode,
  and leaves her attempts and opened state untouched. Close it to keep editing;
  only **Save** publishes the changes. Images upload when selected, but aren't
  attached to her door until Save.
- **Test** in the overview opens the saved calendar door (`?test=13`).
- **Preview all** (`?preview=1`) shows every door's content at once.

Manual access controls are under **Her door** on a door's admin page, and each
one asks first:

- **Open for her now** (`force_open`): skips the date, timer and passcode. **Close again** undoes it.
- **Reset tries**: gives her all 25 passcode tries back.
- **Ask for passcode again**: clears `passcode_opened_at`.
