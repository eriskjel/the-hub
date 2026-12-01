import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, type FakeDb } from "@/tests/fakeSupabase";

const { createAdmin, requireAdmin } = vi.hoisted(() => ({
    createAdmin: vi.fn(),
    requireAdmin: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/utils/supabase/admin", () => ({ createAdminClient: createAdmin }));
vi.mock("@/lib/auth/requireAdmin.server", () => ({ requireAdmin }));
vi.mock("@/utils/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));

import {
    applyHerDoorAction,
    createImageUpload,
    type DoorInput,
    loadAdminDoor,
    loadAdminDoors,
    saveDoorContent,
} from "../admin.server";
import { cleanupAdventImages, IMAGE_RETENTION_MS, maintainAdventImages } from "../images.server";

const NOW = new Date("2026-12-05T12:00:00Z");
const A = "2026/04-aaaaaaaa.jpg";
const B = "2026/04-bbbbbbbb.jpg";
const C = "2026/04-cccccccc.jpg";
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
let stored: Map<string, string>;
let removed: string[];
let beforeCopy: (() => Promise<void>) | undefined;
let beforeRemove: (() => Promise<void>) | undefined;
let failList: boolean;
let failRemove: boolean;
const put = (path: string, age = 0) => stored.set(path, new Date(Date.now() - age).toISOString());
const door = (day: number) => db.tables.advent_door.find((r) => r.day === day)!;
const version = async (day: number) =>
    (await loadAdminDoor({ year: 2026, day, openThrough: 5, now: NOW }))!.version;
const save = async (day: number, data = input()) =>
    saveDoorContent(2026, day, data, await version(day));

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    requireAdmin.mockResolvedValue({ user: { id: "admin" } });
    stored = new Map();
    removed = [];
    beforeCopy = undefined;
    beforeRemove = undefined;
    failList = false;
    failRemove = false;
    put(A);
    db = fakeDb(
        {
            advent_door: [
                row(4, {
                    passcode: "Nordlys",
                    passcode_attempts: 7,
                    passcode_opened_at: NOW.toISOString(),
                    image_path: A,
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
                    info: async (path: string) => ({
                        data: stored.has(path) ? { createdAt: stored.get(path) } : null,
                        error: stored.has(path) ? null : { message: "missing" },
                    }),
                    copy: async (path: string, target: string) => {
                        const hook = beforeCopy;
                        beforeCopy = undefined;
                        await hook?.();
                        if (!stored.has(path)) return { error: { message: "missing" } };
                        // Model a provider preserving source metadata, as well as a fresh destination path.
                        stored.set(target, stored.get(path)!);
                        return { data: { path: target }, error: null };
                    },
                    list: async (folder: string, opts: { offset: number; limit: number }) => {
                        if (failList)
                            return { data: null, error: { message: "storage unavailable" } };
                        const files =
                            folder === ""
                                ? [...new Set([...stored.keys()].map((p) => p.split("/")[0]))].map(
                                      (name) => ({ name, created_at: "" })
                                  )
                                : [...stored]
                                      .filter(([p]) => p.startsWith(`${folder}/`))
                                      .map(([p, created_at]) => ({
                                          name: p.slice(folder.length + 1),
                                          created_at,
                                      }));
                        files.sort((a, b) => a.name.localeCompare(b.name));
                        return {
                            data: files.slice(opts.offset, opts.offset + opts.limit),
                            error: null,
                        };
                    },
                    remove: async (paths: string[]) => {
                        const hook = beforeRemove;
                        beforeRemove = undefined;
                        await hook?.();
                        if (failRemove) return { error: { message: "storage unavailable" } };
                        removed.push(...paths);
                        paths.forEach((p) => stored.delete(p));
                        return { error: null };
                    },
                }),
            },
        })
    );
});
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.clearAllMocks();
});

describe("admin loaders", () => {
    it.each(["list", "door"])(
        "rejects a revoked admin before %s loads service-role data or storage",
        async (kind) => {
            requireAdmin.mockRejectedValueOnce(new Error("denied"));
            await expect(
                kind === "list"
                    ? loadAdminDoors({ year: 2026, openThrough: 5, locale: "no" })
                    : loadAdminDoor({ year: 2026, day: 4, openThrough: 5, locale: "no" })
            ).rejects.toThrow("denied");
            expect(requireAdmin).toHaveBeenCalledWith("no");
            expect(createAdmin).not.toHaveBeenCalled();
        }
    );
    it("lists all doors with her state", async () => {
        const doors = await loadAdminDoors({ year: 2026, openThrough: 5, now: NOW });
        expect(doors).toHaveLength(24);
        expect(doors[3]).toMatchObject({ exists: true, passcodeAttempts: 7, herState: "open" });
        expect(doors[8]).toMatchObject({ forceOpen: true, herState: "open" });
        expect(doors[12]).toMatchObject({ exists: false, title: "", herState: "future" });
    });
});

describe("saveDoorContent", () => {
    it("creates a door, converts Oslo time and returns a stable version", async () => {
        const result = await save(
            13,
            input({
                unlockAt: "2026-12-13T18:00",
                passcode: "  hemmelig ",
                linkUrl: "https://x.no",
            })
        );
        expect(result).toMatchObject({ ok: true, imagePath: null });
        expect(door(13)).toMatchObject({
            title: "Spa",
            unlock_at: "2026-12-13T17:00:00.000Z",
            passcode: "hemmelig",
            link_url: "https://x.no",
        });
        // PostgREST can serialize the same timestamptz differently from JS.
        door(13).unlock_at = "2026-12-13T17:00:00+00:00";
        expect(result.ok && result.version).toBe(await version(13));
    });
    it("does not overwrite recipient state, including a concurrent passcode opening", async () => {
        const token = await version(4);
        db.beforeNext("advent_door", "update", () => {
            door(4).force_open = true;
            door(4).passcode_attempts = 8;
        });
        expect(await saveDoorContent(2026, 4, input({ imagePath: A }), token)).toMatchObject({
            ok: true,
        });
        expect(door(4)).toMatchObject({
            title: "Spa",
            passcode_attempts: 8,
            passcode_opened_at: NOW.toISOString(),
            force_open: true,
        });
    });
    it("rejects bad fields and unsafe image paths without saving", async () => {
        expect(
            await save(4, input({ linkUrl: "javascript:alert(1)", unlockAt: "2026-02-30T10:00" }))
        ).toMatchObject({ ok: false, errors: { linkUrl: "invalidUrl", unlockAt: "invalidTime" } });
        expect(await save(4, input({ imagePath: "2025/other.jpg" }))).toMatchObject({
            ok: false,
            errors: { image: "invalidImage" },
        });
        expect(door(4).title).toBe("Title 4");
    });
    it("keeps an existing hand-set image but publishes a new upload under a fresh name", async () => {
        door(9).image_path = "2026/09.jpg";
        expect(await save(9, input({ imagePath: "2026/09.jpg" }))).toMatchObject({
            ok: true,
            imagePath: "2026/09.jpg",
        });
        put("2026/09-0123abcd.png");
        put("2026/10-0123abcd.png");
        const result = await save(9, input({ imagePath: "2026/09-0123abcd.png" }));
        expect(result.ok && result.imagePath).toMatch(/^2026\/09-[0-9a-f]{32}-\d{13}\.png$/);
        expect(stored.has(String(door(9).image_path))).toBe(true);
        expect(await save(9, input({ imagePath: "2026/10-0123abcd.png" }))).toMatchObject({
            ok: false,
        });
        expect(removed).toEqual([]);
    });
    it("rejects a stale text-only save instead of restoring a replaced image", async () => {
        const oldVersion = await version(4);
        put(B);
        const result = await saveDoorContent(2026, 4, input({ imagePath: B }), oldVersion);
        expect(result.ok).toBe(true);
        expect(await saveDoorContent(2026, 4, input({ imagePath: A }), oldVersion)).toEqual({
            ok: false,
            conflict: true,
            errors: null,
        });
        expect(result.ok && door(4).image_path).toBe(result.ok && result.imagePath);
        expect(stored.has(String(door(4).image_path))).toBe(true);
    });
    it("rejects a concurrent edit between loading the row and writing it", async () => {
        const token = await version(4);
        db.beforeNext("advent_door", "update", () => {
            door(4).title = "Other tab";
        });
        expect(await saveDoorContent(2026, 4, input({ imagePath: A }), token)).toEqual({
            ok: false,
            conflict: true,
            errors: null,
        });
        expect(door(4).title).toBe("Other tab");
    });
    it("permits only one simultaneous image save and keeps the winning object", async () => {
        const token = await version(4);
        put(B);
        put(C);
        const results = await Promise.all([
            saveDoorContent(2026, 4, input({ imagePath: B }), token),
            saveDoorContent(2026, 4, input({ imagePath: C }), token),
        ]);
        expect(results.filter((r) => r.ok)).toHaveLength(1);
        expect(results.filter((r) => !r.ok && r.conflict)).toHaveLength(1);
        expect(stored.has(String(door(4).image_path))).toBe(true);
        expect(removed).toEqual([]);
    });
    it("rejects a racing first save rather than overwriting a newly created door", async () => {
        const token = await version(13);
        db.beforeNext("advent_door", "insert", () => {
            db.tables.advent_door.push(row(13, { title: "Other tab" }));
        });
        expect(await saveDoorContent(2026, 13, input(), token)).toEqual({
            ok: false,
            conflict: true,
            errors: null,
        });
        expect(door(13).title).toBe("Other tab");
    });
    it("preserves another tab's draft during a text-only save", async () => {
        put(B);
        await save(4, input({ imagePath: A }));
        expect(stored.has(B)).toBe(true);
        expect(removed).toEqual([]);
    });
    it("does not attach an expired or missing image", async () => {
        put(B, IMAGE_RETENTION_MS);
        expect(await save(4, input({ imagePath: B }))).toMatchObject({
            ok: false,
            errors: { image: "invalidImage" },
        });
        expect(await save(4, input({ imagePath: C }))).toMatchObject({
            ok: false,
            errors: { image: "invalidImage" },
        });
        expect(door(4).image_path).toBe(A);
    });
    it("fails safely when GC expires the source between validation and copy", async () => {
        put(B, IMAGE_RETENTION_MS - 1000);
        beforeCopy = async () => {
            vi.setSystemTime(new Date(NOW.getTime() + 2000));
            await cleanupAdventImages();
        };
        expect(await save(4, input({ imagePath: B }))).toMatchObject({
            ok: false,
            errors: { image: "invalidImage" },
        });
        expect(door(4).image_path).toBe(A);
    });
    it("keeps a freshly published object when its source expires, even if metadata was copied", async () => {
        put(B, IMAGE_RETENTION_MS - 1000);
        const result = await save(4, input({ imagePath: B }));
        expect(result.ok).toBe(true);
        vi.setSystemTime(new Date(NOW.getTime() + 2000));
        await cleanupAdventImages();
        expect(stored.has(B)).toBe(false);
        expect(stored.has(String(door(4).image_path))).toBe(true);
    });
});

describe("deferred image cleanup", () => {
    it("removes only expired, unreferenced generated files, across years", async () => {
        put(A, IMAGE_RETENTION_MS * 2);
        put(B, IMAGE_RETENTION_MS * 2);
        put(C);
        put("2025/13-12345678.png", IMAGE_RETENTION_MS * 2);
        put("2026/04.jpg", IMAGE_RETENTION_MS * 2);
        await cleanupAdventImages();
        expect(removed.sort()).toEqual(["2025/13-12345678.png", B].sort());
        expect(stored.has(A)).toBe(true);
        expect(stored.has(C)).toBe(true);
        expect(stored.has("2026/04.jpg")).toBe(true);
    });
    it("cannot revive an old GC candidate while deletion is in flight", async () => {
        put(B, IMAGE_RETENTION_MS * 2);
        beforeRemove = async () => {
            expect(await save(4, input({ imagePath: B }))).toMatchObject({ ok: false });
        };
        await cleanupAdventImages();
        expect(door(4).image_path).toBe(A);
        expect(stored.has(A)).toBe(true);
    });
    it("cleans abandoned drafts on a later admin overview visit even without a save", async () => {
        put(B, IMAGE_RETENTION_MS * 2);
        await loadAdminDoors({ year: 2026, openThrough: 5 });
        expect(stored.has(B)).toBe(false);
    });
    it("paginates object lists before deletion and retains another door's reference", async () => {
        for (let i = 0; i < 1002; i++)
            put(`2026/04-${i.toString(16).padStart(8, "0")}.png`, IMAGE_RETENTION_MS * 2);
        const shared = "2026/04-000003e9.png";
        db.tables.advent_door.push(row(3, { year: 2025, image_path: shared }));
        await cleanupAdventImages();
        expect(removed).toHaveLength(1001);
        expect(stored.has(shared)).toBe(true);
    });
    it("fails closed on reference reads and tolerates storage outages without failing the overview", async () => {
        put(B, IMAGE_RETENTION_MS * 2);
        db.failNext("advent_door", "select");
        await expect(cleanupAdventImages()).rejects.toThrow("references");
        expect(removed).toEqual([]);
        failList = true;
        const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
        expect(await loadAdminDoors({ year: 2026, openThrough: 5 })).toHaveLength(24);
        expect(warning).toHaveBeenCalledOnce();
    });
    it("retries a failed deletion on the next maintenance pass", async () => {
        put(B, IMAGE_RETENTION_MS * 2);
        failRemove = true;
        vi.spyOn(console, "warn").mockImplementation(() => {});
        await maintainAdventImages();
        expect(stored.has(B)).toBe(true);
        failRemove = false;
        await maintainAdventImages();
        expect(stored.has(B)).toBe(false);
    });
});

it("creates a signed upload for an image with a unique server-issued path", async () => {
    expect((await createImageUpload(2026, 7, "image/jpeg"))?.path).toMatch(
        /^2026\/07-[0-9a-f]{32}-\d{13}\.jpg$/
    );
    expect(await createImageUpload(2026, 7, "image/svg+xml")).toBeNull();
    expect(await createImageUpload(2026, 25, "image/png")).toBeNull();
});

it("opens, closes, resets tries and relocks without changing content", async () => {
    await applyHerDoorAction(2026, 13, "open");
    expect(door(13).force_open).toBe(true);
    await applyHerDoorAction(2026, 9, "close");
    expect(door(9).force_open).toBe(false);
    await applyHerDoorAction(2026, 4, "resetTries");
    expect(door(4).passcode_attempts).toBe(0);
    await applyHerDoorAction(2026, 4, "relock");
    expect(door(4).passcode_opened_at).toBeNull();
    expect(door(4).title).toBe("Title 4");
    await expect(applyHerDoorAction(2026, 0, "open")).rejects.toThrow();
    await expect(applyHerDoorAction(2026, 4, "nope" as never)).rejects.toThrow();
});
