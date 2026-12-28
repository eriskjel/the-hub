import "server-only";

import { timingSafeEqual } from "node:crypto";
import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "@/utils/supabase/admin";
import { createClient } from "@/utils/supabase/server";
import { isAdminFromUser } from "@/lib/auth/isAdmin";
import { ADVENT_IN_SEASON, MAX_PASSCODE_ATTEMPTS } from "./constants";
import { ADVENT_DOORS, ADVENT_TIME_ZONE, type CalendarDate, osloDate } from "./dates";

export const IMAGE_BUCKET = "advent";
const SIGNED_URL_TTL_SECONDS = 60 * 60 * 6;
export { MAX_PASSCODE_ATTEMPTS } from "./constants";

export type DoorContent = {
    title: string;
    body: string;
    imageUrl: string | null;
    linkUrl: string | null;
    linkLabel: string | null;
};

/**
 * - future:   its day hasn't come yet
 * - timed:    its day has come, but it has an `unlock_at` in the future
 * - passcode: needs a code given in person
 * - open:     content included
 *
 * Admin only:
 * - `forced`: the door was opened for her early ("open for her now").
 * - `test`:   the content of a door that isn't open for her, so the admin can
 *             test it without opening it. Never set for her.
 */
export type Door = { day: number; forced?: boolean; test?: DoorContent | null } & (
    | { state: "future" }
    | { state: "timed"; unlockAt: string; unlockLabel: string }
    | { state: "passcode" }
    | { state: "open"; content: DoorContent | null }
);

/** recipient: the account in ADVENT_RECIPIENT. admin: any admin (sees the same, plus controls). */
export type Viewer = { kind: "recipient" | "admin"; user: User };

export type Row = {
    day: number;
    title: string;
    body: string;
    image_path: string | null;
    link_url: string | null;
    link_label: string | null;
    unlock_at: string | null;
    passcode: string | null;
    passcode_opened_at: string | null;
    passcode_attempts: number;
    force_open: boolean;
};

export const ROW_COLUMNS =
    "day, title, body, image_path, link_url, link_label, unlock_at, passcode, passcode_opened_at, passcode_attempts, force_open";

function safeEqual(candidate: string, expected: string): boolean {
    const a = Buffer.from(candidate);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
}

/** ADVENT_RECIPIENT may be an email or a user id (comma-separate to allow several). */
export function isRecipient(user: Pick<User, "id" | "email">): boolean {
    const allowed = (process.env.ADVENT_RECIPIENT ?? "")
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
    return (
        allowed.includes(user.id.toLowerCase()) ||
        allowed.includes((user.email ?? "").toLowerCase())
    );
}

/** Who is looking at the calendar, or null if they shouldn't know it exists. */
export async function getAdventViewer(): Promise<Viewer | null> {
    const supabase = await createClient();
    const {
        data: { user },
    } = await supabase.auth.getUser();
    if (!user) return null;
    // Admin first: an admin listed in ADVENT_RECIPIENT keeps the controls and
    // can test passcodes without using them up.
    if (isAdminFromUser(user)) return { kind: "admin", user };
    if (ADVENT_IN_SEASON && isRecipient(user)) return { kind: "recipient", user };
    return null;
}

/**
 * Today's date in Oslo. In development only, ADVENT_TODAY=YYYY-MM-DD pretends
 * it's another day, so later doors can be tried out. Ignored in production.
 */
export function adventToday(): CalendarDate {
    const fake = process.env.NODE_ENV !== "production" ? process.env.ADVENT_TODAY : undefined;
    const m = fake?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
    return osloDate();
}

export function adventYear(today: CalendarDate = adventToday()): number {
    const fromEnv = Number(process.env.ADVENT_YEAR);
    return Number.isInteger(fromEnv) && fromEnv > 2000 ? fromEnv : today.year;
}

function normalisePasscode(s: string): string {
    return s.trim().toLowerCase().normalize("NFC");
}

function formatUnlock(iso: string, locale: string): string {
    return new Intl.DateTimeFormat(locale === "no" ? "nb-NO" : "en-GB", {
        timeZone: ADVENT_TIME_ZONE,
        weekday: "long",
        day: "numeric",
        month: "long",
        hour: "2-digit",
        minute: "2-digit",
    }).format(new Date(iso));
}

export async function signImages(paths: string[]): Promise<Map<string, string>> {
    const signed = new Map<string, string>();
    if (paths.length === 0) return signed;
    const { data } = await createAdminClient()
        .storage.from(IMAGE_BUCKET)
        .createSignedUrls(paths, SIGNED_URL_TTL_SECONDS);
    for (const u of data ?? []) if (u.path && u.signedUrl) signed.set(u.path, u.signedUrl);
    return signed;
}

function toContent(row: Row, signed: Map<string, string>): DoorContent {
    return {
        title: row.title,
        body: row.body,
        imageUrl: row.image_path ? (signed.get(row.image_path) ?? null) : null,
        linkUrl: row.link_url,
        linkLabel: row.link_label,
    };
}

/** Pure: which state a door is in right now. */
export function doorState(
    row: Pick<Row, "unlock_at" | "passcode" | "passcode_opened_at" | "force_open"> | undefined,
    day: number,
    openThrough: number,
    now: Date
): Door["state"] {
    if (row?.force_open) return "open";
    if (day > openThrough) return "future";
    if (row?.unlock_at && new Date(row.unlock_at) > now) return "timed";
    if (row?.passcode && !row.passcode_opened_at) return "passcode";
    return "open";
}

/**
 * Loads the calendar. Content is only attached to doors that are open, so
 * nothing behind a future, timed or passcode door ever leaves the server.
 */
export async function loadAdventDoors(opts: {
    year: number;
    openThrough: number;
    locale: string;
    /** Admin preview: show every door's content regardless of locks. */
    preview?: boolean;
    /** Include `forced`, and `test` content for doors that aren't open for her. */
    forAdmin?: boolean;
    now?: Date;
}): Promise<Door[]> {
    const now = opts.now ?? new Date();

    const { data, error } = await createAdminClient()
        .from("advent_door")
        .select(ROW_COLUMNS)
        .eq("year", opts.year);
    if (error) throw new Error(`Failed to load advent doors: ${error.message}`);
    const rows = new Map(((data ?? []) as Row[]).map((r) => [r.day, r]));

    const states = Array.from({ length: ADVENT_DOORS }, (_, i): Door["state"] =>
        opts.preview ? "open" : doorState(rows.get(i + 1), i + 1, opts.openThrough, now)
    );

    const signed = await signImages(
        [...rows.values()]
            .filter((r) => (opts.forAdmin || states[r.day - 1] === "open") && r.image_path)
            .map((r) => r.image_path!)
    );

    return states.map((state, i): Door => {
        const day = i + 1;
        const row = rows.get(day);
        const forced = opts.forAdmin ? !!row?.force_open : undefined;
        const test = opts.forAdmin ? (row ? toContent(row, signed) : null) : undefined;
        switch (state) {
            case "timed":
                return {
                    day,
                    forced,
                    test,
                    state,
                    unlockAt: row!.unlock_at!,
                    unlockLabel: formatUnlock(row!.unlock_at!, opts.locale),
                };
            case "open":
                return { day, forced, state, content: row ? toContent(row, signed) : null };
            default:
                return { day, forced, test, state };
        }
    });
}

export type PasscodeResult =
    | { ok: true; content: DoorContent }
    | { ok: false; reason: "wrong" | "tooMany" | "unavailable" };

/**
 * Checks a passcode for one door. On success the door is marked as opened in
 * the database, so it stays open on every device from then on.
 */
export async function tryPasscode(opts: {
    year: number;
    day: number;
    openThrough: number;
    code: string;
    /** false for admins testing the door, so they don't use it up for her. */
    record: boolean;
    now?: Date;
}): Promise<PasscodeResult> {
    const now = opts.now ?? new Date();
    if (!Number.isInteger(opts.day) || opts.day < 1 || opts.day > ADVENT_DOORS) {
        return { ok: false, reason: "unavailable" };
    }

    const db = createAdminClient();
    const { data, error } = await db
        .from("advent_door")
        .select(ROW_COLUMNS)
        .eq("year", opts.year)
        .eq("day", opts.day)
        .maybeSingle();
    if (error) throw new Error(`Failed to load advent door: ${error.message}`);
    const row = data as Row | null;

    if (!row || doorState(row, opts.day, opts.openThrough, now) !== "passcode") {
        return { ok: false, reason: "unavailable" };
    }
    if (opts.record) {
        // Reserve a try before checking the code, so simultaneous requests
        // cannot all spend the same remaining attempt (including correct guesses).
        const { data: attempt, error: attemptError } = await db.rpc(
            "advent_take_passcode_attempt",
            {
                p_year: opts.year,
                p_day: opts.day,
            }
        );
        if (attemptError)
            throw new Error(`Failed to record advent attempt: ${attemptError.message}`);
        if (attempt == null) return { ok: false, reason: "tooMany" };
    } else if (row.passcode_attempts >= MAX_PASSCODE_ATTEMPTS) {
        return { ok: false, reason: "tooMany" };
    }

    const correct = safeEqual(normalisePasscode(opts.code), normalisePasscode(row.passcode!));
    if (opts.record && correct) {
        const { error: updateError } = await db
            .from("advent_door")
            .update({ passcode_opened_at: now.toISOString() })
            .eq("year", opts.year)
            .eq("day", opts.day);
        if (updateError) throw new Error(`Failed to update advent door: ${updateError.message}`);
    }
    if (!correct) return { ok: false, reason: "wrong" };

    const signed = await signImages(row.image_path ? [row.image_path] : []);
    return { ok: true, content: toContent(row, signed) };
}

/** Admin: open a door for her right now (or close it again). */
export async function setForceOpen(year: number, day: number, open: boolean): Promise<void> {
    if (!Number.isInteger(day) || day < 1 || day > ADVENT_DOORS) throw new Error("Invalid day");
    const { error } = await createAdminClient()
        .from("advent_door")
        .upsert({ year, day, force_open: open }, { onConflict: "year,day" });
    if (error) throw new Error(`Failed to update advent door: ${error.message}`);
}
