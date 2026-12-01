import "server-only";

import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/utils/supabase/admin";
import { IMAGE_BUCKET } from "./calendar.server";

export const IMAGE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const PAGE_SIZE = 1000;
const UPLOAD_PATH =
    /^(\d{4})\/(0[1-9]|1\d|2[0-4])-(?:[0-9a-f]{8}|[0-9a-f]{32})(?:-(\d{13}))?\.(jpg|png|webp|gif)$/;

export function imagePathFor(year: number, day: number, ext: string): string {
    return `${year}/${String(day).padStart(2, "0")}-${randomUUID().replace(/-/g, "")}-${Date.now()}.${ext}`;
}

// Copies may inherit object metadata; the server-issued filename also records their age.
function createdAt(path: string, storageTime: string): number {
    const issuedAt = Number(path.match(UPLOAD_PATH)?.[3] ?? 0);
    const storedAt = Date.parse(storageTime);
    return Number.isFinite(storedAt) ? Math.max(storedAt, issuedAt) : NaN;
}

/** New references always get a fresh object; they never revive a GC candidate. */
export async function publishImage(
    year: number,
    day: number,
    path: string
): Promise<string | null> {
    const match = path.match(UPLOAD_PATH);
    if (!match || Number(match[1]) !== year || Number(match[2]) !== day) return null;
    const storage = createAdminClient().storage.from(IMAGE_BUCKET);
    const { data, error } = await storage.info(path);
    if (error || !data || !(createdAt(path, data.createdAt) > Date.now() - IMAGE_RETENTION_MS)) {
        return null;
    }
    const published = imagePathFor(year, day, match[4]);
    // If GC removed an expired source after the check, copy fails and no row is written.
    const { error: copyError } = await storage.copy(path, published);
    if (copyError) return null;
    return published;
}

/**
 * Deferred GC, invoked by authenticated admin activity (also when a draft wasn't saved).
 * Recent uploads survive for seven days. Current references and hand-set filenames survive.
 * Saves either retain their current reference with a conditional update, or publish a NEW
 * object. Consequently an old, unreferenced candidate cannot be reattached during this sweep.
 * Collect lists before deleting so offset pagination cannot skip objects after a removal.
 */
export async function cleanupAdventImages(now = new Date()): Promise<void> {
    const db = createAdminClient();
    const storage = db.storage.from(IMAGE_BUCKET);
    async function list(folder: string) {
        const files: { name: string; created_at: string }[] = [];
        for (let offset = 0; ; offset += PAGE_SIZE) {
            const { data, error } = await storage.list(folder, {
                limit: PAGE_SIZE,
                offset,
                sortBy: { column: "name", order: "asc" },
            });
            if (error) throw new Error(`Failed to list advent images: ${error.message}`);
            files.push(...(data ?? []));
            if (!data || data.length < PAGE_SIZE) return files;
        }
    }
    const candidates: string[] = [];
    for (const folder of await list("")) {
        if (!/^\d{4}$/.test(folder.name)) continue;
        for (const file of await list(folder.name)) {
            const path = `${folder.name}/${file.name}`;
            if (
                UPLOAD_PATH.test(path) &&
                createdAt(path, file.created_at) <= now.getTime() - IMAGE_RETENTION_MS
            ) {
                candidates.push(path);
            }
        }
    }
    if (!candidates.length) return;
    const referenced = new Set<string>();
    // Check every year's references, including an image reused by another door.
    for (let offset = 0; ; offset += PAGE_SIZE) {
        const { data, error } = await db
            .from("advent_door")
            .select("image_path")
            .order("year")
            .order("day")
            .range(offset, offset + PAGE_SIZE - 1);
        if (error) throw new Error(`Failed to check advent image references: ${error.message}`);
        for (const row of data ?? []) if (row.image_path) referenced.add(row.image_path);
        if (!data || data.length < PAGE_SIZE) break;
    }
    const unused = candidates.filter((path) => !referenced.has(path));
    for (let offset = 0; offset < unused.length; offset += PAGE_SIZE) {
        const { error } = await storage.remove(unused.slice(offset, offset + PAGE_SIZE));
        if (error) throw new Error(`Failed to clean advent images: ${error.message}`);
    }
}

/** Cleanup failure must not turn an already committed save into a reported failure. */
export async function maintainAdventImages(): Promise<void> {
    try {
        await cleanupAdventImages();
    } catch (error) {
        console.warn("Advent image cleanup failed; a later admin visit will retry", error);
    }
}
