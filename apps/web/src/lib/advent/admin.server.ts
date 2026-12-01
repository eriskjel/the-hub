import "server-only";

import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/utils/supabase/admin";
import {
    type Door,
    doorState,
    IMAGE_BUCKET,
    type Row,
    ROW_COLUMNS,
    setForceOpen,
    signImages,
} from "./calendar.server";
import { ADVENT_DOORS, osloLocalToIso } from "./dates";

/** One door as the admin page sees it: everything stored, plus her side of it. */
export type AdminDoor = {
    day: number;
    /** False until the door has a row (an empty door). */
    exists: boolean;
    title: string;
    body: string;
    imagePath: string | null;
    imageUrl: string | null;
    linkUrl: string | null;
    linkLabel: string | null;
    unlockAt: string | null;
    passcode: string | null;
    passcodeOpenedAt: string | null;
    passcodeAttempts: number;
    forceOpen: boolean;
    /** What she sees right now. */
    herState: Door["state"];
};

function isDay(day: number): boolean {
    return Number.isInteger(day) && day >= 1 && day <= ADVENT_DOORS;
}

function toAdminDoor(
    day: number,
    row: Row | undefined,
    openThrough: number,
    now: Date,
    signed: Map<string, string>
): AdminDoor {
    return {
        day,
        exists: !!row,
        title: row?.title ?? "",
        body: row?.body ?? "",
        imagePath: row?.image_path ?? null,
        imageUrl: row?.image_path ? (signed.get(row.image_path) ?? null) : null,
        linkUrl: row?.link_url ?? null,
        linkLabel: row?.link_label ?? null,
        unlockAt: row?.unlock_at ?? null,
        passcode: row?.passcode ?? null,
        passcodeOpenedAt: row?.passcode_opened_at ?? null,
        passcodeAttempts: row?.passcode_attempts ?? 0,
        forceOpen: row?.force_open ?? false,
        herState: doorState(row, day, openThrough, now),
    };
}

async function loadRows(year: number, day?: number): Promise<Map<number, Row>> {
    let query = createAdminClient().from("advent_door").select(ROW_COLUMNS).eq("year", year);
    if (day !== undefined) query = query.eq("day", day);
    const { data, error } = await query;
    if (error) throw new Error(`Failed to load advent doors: ${error.message}`);
    return new Map(((data ?? []) as Row[]).map((r) => [r.day, r]));
}

/** All 24 doors for the overview. Images aren't signed: the list doesn't show them. */
export async function loadAdminDoors(opts: {
    year: number;
    openThrough: number;
    now?: Date;
}): Promise<AdminDoor[]> {
    const now = opts.now ?? new Date();
    const rows = await loadRows(opts.year);
    return Array.from({ length: ADVENT_DOORS }, (_, i) =>
        toAdminDoor(i + 1, rows.get(i + 1), opts.openThrough, now, new Map())
    );
}

/** One door for the editor, with a signed URL for its image. */
export async function loadAdminDoor(opts: {
    year: number;
    day: number;
    openThrough: number;
    now?: Date;
}): Promise<AdminDoor | null> {
    if (!isDay(opts.day)) return null;
    const row = (await loadRows(opts.year, opts.day)).get(opts.day);
    const signed = await signImages(row?.image_path ? [row.image_path] : []);
    return toAdminDoor(opts.day, row, opts.openThrough, opts.now ?? new Date(), signed);
}

// --- saving content ------------------------------------------------------------

/** What the editor form sends. `unlockAt` is a `datetime-local` value in Oslo time. */
export type DoorInput = {
    title: string;
    body: string;
    linkUrl: string;
    linkLabel: string;
    unlockAt: string;
    passcode: string;
    imagePath: string | null;
};

export type DoorField =
    | "title"
    | "body"
    | "linkUrl"
    | "linkLabel"
    | "unlockAt"
    | "passcode"
    | "image";
export type DoorFieldError = "tooLong" | "invalidUrl" | "invalidTime" | "invalidImage";
export type SaveDoorResult =
    | { ok: true }
    | { ok: false; errors: Partial<Record<DoorField, DoorFieldError>> };

const LIMITS = { title: 200, body: 10_000, linkUrl: 2_000, linkLabel: 80, passcode: 200 };

const IMAGE_TYPES: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
};

const pad = (day: number) => String(day).padStart(2, "0");

/** Images uploaded from the admin page: `2026/13-ab12cd34.jpg`. */
function isUploadedImagePath(path: string, year: number, day: number): boolean {
    return new RegExp(`^${year}/${pad(day)}-[0-9a-f]{8}\\.(jpg|png|webp|gif)$`).test(path);
}

function isHttpUrl(value: string): boolean {
    try {
        const u = new URL(value);
        return u.protocol === "https:" || u.protocol === "http:";
    } catch {
        return false;
    }
}

const blankToNull = (s: string) => (s.trim() === "" ? null : s.trim());

/**
 * Saves a door's content. Only content columns are written: her state
 * (passcode tries, opened, force_open) is left as it is.
 */
export async function saveDoorContent(
    year: number,
    day: number,
    input: DoorInput
): Promise<SaveDoorResult> {
    if (!isDay(day)) throw new Error("Invalid day");
    const errors: Partial<Record<DoorField, DoorFieldError>> = {};

    const title = String(input.title ?? "").trim();
    const body = String(input.body ?? "").trimEnd();
    const linkUrl = blankToNull(String(input.linkUrl ?? ""));
    const linkLabel = blankToNull(String(input.linkLabel ?? ""));
    const passcode = blankToNull(String(input.passcode ?? ""));
    const unlockLocal = String(input.unlockAt ?? "").trim();
    const unlockAt = unlockLocal ? osloLocalToIso(unlockLocal) : null;
    const imagePath = input.imagePath ? String(input.imagePath) : null;

    if (title.length > LIMITS.title) errors.title = "tooLong";
    if (body.length > LIMITS.body) errors.body = "tooLong";
    if (linkUrl && (linkUrl.length > LIMITS.linkUrl || !isHttpUrl(linkUrl)))
        errors.linkUrl = "invalidUrl";
    if (linkLabel && linkLabel.length > LIMITS.linkLabel) errors.linkLabel = "tooLong";
    if (passcode && passcode.length > LIMITS.passcode) errors.passcode = "tooLong";
    if (unlockLocal && !unlockAt) errors.unlockAt = "invalidTime";

    const current = (await loadRows(year, day)).get(day);
    const previousImage = current?.image_path ?? null;
    const uploads = await listDoorUploads(year, day);
    // Keep what's stored (it may have been set by hand), or take a fresh upload for
    // this door that is still in storage. A tab opened before another save may hold
    // an upload that save already deleted; saving it would point the door at nothing.
    if (imagePath && imagePath !== previousImage && !uploads.includes(imagePath)) {
        errors.image = "invalidImage";
    }
    if (Object.keys(errors).length > 0) return { ok: false, errors };

    const db = createAdminClient();
    const { error } = await db.from("advent_door").upsert(
        {
            year,
            day,
            title,
            body,
            image_path: imagePath,
            link_url: linkUrl,
            link_label: linkLabel,
            unlock_at: unlockAt,
            passcode,
        },
        { onConflict: "year,day" }
    );
    if (error) throw new Error(`Failed to save advent door: ${error.message}`);

    // Tidy up every image this page uploaded for the door that it no longer uses:
    // the one it replaced, and any picked and then swapped out before saving.
    // Hand-set paths don't match the upload naming, so they're never touched.
    const unused = uploads.filter((path) => path !== imagePath);
    if (unused.length > 0) await db.storage.from(IMAGE_BUCKET).remove(unused);
    return { ok: true };
}

/** Paths of the images uploaded from the admin page for one door. */
async function listDoorUploads(year: number, day: number): Promise<string[]> {
    const { data, error } = await createAdminClient()
        .storage.from(IMAGE_BUCKET)
        .list(String(year), { search: `${pad(day)}-`, limit: 1000 });
    if (error) throw new Error(`Failed to list advent images: ${error.message}`);
    return (data ?? [])
        .map((file) => `${year}/${file.name}`)
        .filter((path) => isUploadedImagePath(path, year, day));
}

/**
 * A one-time URL the admin's browser uploads a door image to, straight into
 * the private bucket (so the file doesn't pass through a server action).
 * The door uses it once the form is saved.
 */
export async function createImageUpload(
    year: number,
    day: number,
    contentType: string
): Promise<{ path: string; token: string } | null> {
    const ext = IMAGE_TYPES[contentType];
    if (!isDay(day) || !ext) return null;
    const path = `${year}/${pad(day)}-${randomUUID().replace(/-/g, "").slice(0, 8)}.${ext}`;
    const { data, error } = await createAdminClient()
        .storage.from(IMAGE_BUCKET)
        .createSignedUploadUrl(path);
    if (error || !data) throw new Error(`Failed to prepare upload: ${error?.message}`);
    return { path, token: data.token };
}

// --- her side of a door -----------------------------------------------------------

/**
 * The only changes that affect what she sees, apart from content:
 * - open:       open it for her right now, skipping date, timer and passcode
 * - close:      undo that
 * - resetTries: give her all 25 passcode tries back
 * - relock:     ask for the passcode again after she has opened it
 */
export type HerDoorAction = "open" | "close" | "resetTries" | "relock";

export async function applyHerDoorAction(
    year: number,
    day: number,
    action: HerDoorAction
): Promise<void> {
    if (!isDay(day)) throw new Error("Invalid day");
    if (action === "open" || action === "close") {
        return setForceOpen(year, day, action === "open");
    }
    const change =
        action === "resetTries"
            ? { passcode_attempts: 0 }
            : action === "relock"
              ? { passcode_opened_at: null }
              : null;
    if (!change) throw new Error("Invalid action");
    const { error } = await createAdminClient()
        .from("advent_door")
        .update(change)
        .eq("year", year)
        .eq("day", day);
    if (error) throw new Error(`Failed to update advent door: ${error.message}`);
}
