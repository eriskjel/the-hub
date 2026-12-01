import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, type FakeDb } from "@/tests/fakeSupabase";

const { createAdmin } = vi.hoisted(() => ({ createAdmin: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/utils/supabase/admin", () => ({ createAdminClient: createAdmin }));
vi.mock("@/utils/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));

import {
    applyHerDoorAction,
    createImageUpload,
    type DoorInput,
    loadAdminDoors,
    saveDoorContent,
} from "../admin.server";

const NOW = new Date("2026-12-05T12:00:00Z");
const row = (day: number, extra: Record<string, unknown> = {}) => ({
    year: 2026,
    day,
    title: `Title ${day}`,
    body: "",
    image_path: null,
    link_url: null,
    link_label: null,
    unlock_at: null,
    passcode: null,
    passcode_opened_at: null,
    passcode_attempts: 0,
    force_open: false,
    ...extra,
});

const input = (extra: Partial<DoorInput> = {}): DoorInput => ({
    title: "Spa",
    body: "Pakk badetøy",
    linkUrl: "",
    linkLabel: "",
    unlockAt: "",
    passcode: "",
    imagePath: null,
    ...extra,
});

let db: FakeDb;
let removed: string[];
beforeEach(() => {
    removed = [];
    db = fakeDb(
        {
            advent_door: [
                row(4, {
                    passcode: "Nordlys",
                    passcode_attempts: 7,
                    passcode_opened_at: NOW.toISOString(),
                    image_path: "2026/04-aaaaaaaa.jpg",
                }),
                row(9, { force_open: true }),
            ],
        },
        { unique: { advent_door: [["year", "day"]] } }
    );
    createAdmin.mockReturnValue(
        Object.assign(db, {
            storage: {
                from: () => ({
                    createSignedUrls: async () => ({ data: [] }),
                    createSignedUploadUrl: async (path: string) => ({
                        data: { path, token: "tok" },
                        error: null,
                    }),
                    remove: async (paths: string[]) => {
                        removed.push(...paths);
                        return { error: null };
                    },
                }),
            },
        })
    );
});

const door = (day: number) => db.tables.advent_door.find((r) => r.day === day)!;

describe("loadAdminDoors", () => {
    it("lists all 24 doors with her state", async () => {
        const doors = await loadAdminDoors({ year: 2026, openThrough: 5, now: NOW });
        expect(doors).toHaveLength(24);
        expect(doors[3]).toMatchObject({ exists: true, passcodeAttempts: 7, herState: "open" });
        expect(doors[8]).toMatchObject({ forceOpen: true, herState: "open" });
        expect(doors[12]).toMatchObject({ exists: false, title: "", herState: "future" });
    });
});

describe("saveDoorContent", () => {
    it("creates an empty door and converts the time from Oslo", async () => {
        const result = await saveDoorContent(
            2026,
            13,
            input({
                unlockAt: "2026-12-13T18:00",
                passcode: "  hemmelig ",
                linkUrl: "https://x.no",
            })
        );
        expect(result).toEqual({ ok: true });
        expect(door(13)).toMatchObject({
            title: "Spa",
            unlock_at: "2026-12-13T17:00:00.000Z",
            passcode: "hemmelig",
            link_url: "https://x.no",
        });
    });

    it("never changes her side of the door", async () => {
        await saveDoorContent(
            2026,
            4,
            input({ passcode: "Nordlys", imagePath: "2026/04-aaaaaaaa.jpg" })
        );
        expect(door(4)).toMatchObject({
            title: "Spa",
            passcode_attempts: 7,
            passcode_opened_at: NOW.toISOString(),
            force_open: false,
        });
        await saveDoorContent(2026, 9, input());
        expect(door(9).force_open).toBe(true);
    });

    it("rejects bad links, times and image paths without saving", async () => {
        const result = await saveDoorContent(
            2026,
            4,
            input({
                linkUrl: "javascript:alert(1)",
                unlockAt: "2026-02-30T10:00",
                imagePath: "2025/other.jpg",
            })
        );
        expect(result).toEqual({
            ok: false,
            errors: { linkUrl: "invalidUrl", unlockAt: "invalidTime", image: "invalidImage" },
        });
        expect(door(4).title).toBe("Title 4");
    });

    it("keeps a hand-set image path and accepts a fresh upload for the same door", async () => {
        door(9).image_path = "2026/09.jpg";
        expect(await saveDoorContent(2026, 9, input({ imagePath: "2026/09.jpg" }))).toEqual({
            ok: true,
        });
        expect(
            await saveDoorContent(2026, 9, input({ imagePath: "2026/09-0123abcd.png" }))
        ).toEqual({
            ok: true,
        });
        expect(
            await saveDoorContent(2026, 9, input({ imagePath: "2026/10-0123abcd.png" }))
        ).toMatchObject({
            ok: false,
        });
        // The hand-set image wasn't uploaded here, so it's left in storage.
        expect(removed).toEqual([]);
    });

    it("removes an uploaded image the door no longer uses", async () => {
        await saveDoorContent(2026, 4, input({ imagePath: null }));
        expect(door(4).image_path).toBeNull();
        expect(removed).toEqual(["2026/04-aaaaaaaa.jpg"]);
    });
});

describe("createImageUpload", () => {
    it("names the file after the door and accepts only images", async () => {
        const upload = await createImageUpload(2026, 7, "image/jpeg");
        expect(upload?.path).toMatch(/^2026\/07-[0-9a-f]{8}\.jpg$/);
        expect(await createImageUpload(2026, 7, "image/svg+xml")).toBeNull();
        expect(await createImageUpload(2026, 25, "image/png")).toBeNull();
    });
});

describe("applyHerDoorAction", () => {
    it("opens, closes, resets tries and relocks", async () => {
        await applyHerDoorAction(2026, 13, "open");
        expect(door(13).force_open).toBe(true);
        await applyHerDoorAction(2026, 9, "close");
        expect(door(9).force_open).toBe(false);
        await applyHerDoorAction(2026, 4, "resetTries");
        expect(door(4).passcode_attempts).toBe(0);
        await applyHerDoorAction(2026, 4, "relock");
        expect(door(4).passcode_opened_at).toBeNull();
    });

    it("refuses an invalid day or action", async () => {
        await expect(applyHerDoorAction(2026, 0, "open")).rejects.toThrow();
        await expect(applyHerDoorAction(2026, 4, "nope" as never)).rejects.toThrow();
    });
});
