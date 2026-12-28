import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, type FakeDb } from "@/tests/fakeSupabase";

const { createAdmin, getUser, season } = vi.hoisted(() => ({
    createAdmin: vi.fn(),
    getUser: vi.fn(),
    season: { open: true },
}));
vi.mock("server-only", () => ({}));
vi.mock("@/utils/supabase/admin", () => ({ createAdminClient: createAdmin }));
vi.mock("@/utils/supabase/server", () => ({
    createClient: async () => ({ auth: { getUser } }),
}));
vi.mock("../constants", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../constants")>()),
    get ADVENT_IN_SEASON() {
        return season.open;
    },
}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));

import {
    adventToday,
    doorState,
    getAdventViewer,
    isRecipient,
    loadAdventDoors,
    MAX_PASSCODE_ATTEMPTS,
    setForceOpen,
    tryPasscode,
} from "../calendar.server";
import { daysUntilChristmasEve, unlockedThrough } from "../dates";

describe("adventToday", () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllEnvs();
    });

    it("ignores the development date in production and opens only door 1 on December 1", () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-11-30T23:30:00Z"));
        vi.stubEnv("NODE_ENV", "production");
        vi.stubEnv("ADVENT_TODAY", "2026-12-10");

        const today = adventToday();
        expect(today).toEqual({ year: 2026, month: 12, day: 1 });
        expect(daysUntilChristmasEve(2026, today)).toBe(23);
        expect(unlockedThrough(2026, today)).toBe(1);
    });

    it("uses the real Oslo date in development when there is no override", () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-12-01T09:00:00Z"));
        vi.stubEnv("NODE_ENV", "development");
        vi.stubEnv("ADVENT_TODAY", undefined);

        expect(adventToday()).toEqual({ year: 2026, month: 12, day: 1 });
    });

    it("allows an explicit development preview date", () => {
        vi.stubEnv("NODE_ENV", "development");
        vi.stubEnv("ADVENT_TODAY", "2026-12-10");

        expect(adventToday()).toEqual({ year: 2026, month: 12, day: 10 });
    });
});

const NOW = new Date("2026-12-05T12:00:00Z");
const row = (day: number, extra: Record<string, unknown> = {}) => ({
    year: 2026,
    day,
    title: `Title ${day}`,
    body: `Body ${day}`,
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

let db: FakeDb;
beforeEach(() => {
    db = fakeDb(
        {
            advent_door: [
                row(1),
                row(3, { unlock_at: "2026-12-05T17:00:00Z" }),
                row(4, { passcode: "Nordlys" }),
                row(9, { title: "secret future" }),
                row(10, { force_open: true, title: "opened early" }),
            ],
        },
        {
            unique: { advent_door: [["year", "day"]] },
            rpc: {
                advent_take_passcode_attempt: ({ p_year, p_day }, tables) => {
                    const door = tables.advent_door.find(
                        (r) => r.year === p_year && r.day === p_day
                    );
                    if (!door || Number(door.passcode_attempts) >= MAX_PASSCODE_ATTEMPTS)
                        return null;
                    door.passcode_attempts = Number(door.passcode_attempts) + 1;
                    return door.passcode_attempts;
                },
            },
        }
    );
    const client = Object.assign(db, {
        storage: { from: () => ({ createSignedUrls: async () => ({ data: [] }) }) },
    });
    createAdmin.mockReturnValue(client);
});

describe("doorState", () => {
    it("applies date, timer, passcode and force-open in that order", () => {
        expect(doorState(undefined, 6, 5, NOW)).toBe("future");
        expect(doorState(undefined, 5, 5, NOW)).toBe("open");
        expect(doorState(row(3, { unlock_at: "2026-12-05T17:00:00Z" }), 3, 5, NOW)).toBe("timed");
        expect(doorState(row(3, { unlock_at: "2026-12-05T11:00:00Z" }), 3, 5, NOW)).toBe("open");
        expect(doorState(row(4, { passcode: "x" }), 4, 5, NOW)).toBe("passcode");
        expect(
            doorState(row(4, { passcode: "x", passcode_opened_at: NOW.toISOString() }), 4, 5, NOW)
        ).toBe("open");
        expect(doorState(row(20, { force_open: true, passcode: "x" }), 20, 5, NOW)).toBe("open");
    });
});

describe("isRecipient", () => {
    it("matches ADVENT_RECIPIENT by email or id, case-insensitively", () => {
        vi.stubEnv("ADVENT_RECIPIENT", " Her@Example.test , abc-123 ");
        expect(isRecipient({ id: "x", email: "her@example.test" })).toBe(true);
        expect(isRecipient({ id: "ABC-123", email: undefined })).toBe(true);
        expect(isRecipient({ id: "x", email: "someone@else.test" })).toBe(false);
        vi.stubEnv("ADVENT_RECIPIENT", "");
        expect(isRecipient({ id: "x", email: "" })).toBe(false);
        vi.unstubAllEnvs();
    });
});

describe("getAdventViewer", () => {
    const her = { id: "her", email: "her@example.test", app_metadata: {} };
    const admin = { id: "admin", email: "a@example.test", app_metadata: { role: "admin" } };

    afterEach(() => {
        season.open = true;
        vi.unstubAllEnvs();
    });

    it.each([
        [true, "recipient"],
        [false, undefined],
    ])("with the season open=%s, she is seen as %s and admins keep access", async (open, kind) => {
        vi.stubEnv("ADVENT_RECIPIENT", her.email);
        season.open = open;
        getUser.mockResolvedValue({ data: { user: her } });
        expect((await getAdventViewer())?.kind).toBe(kind);
        getUser.mockResolvedValue({ data: { user: admin } });
        expect((await getAdventViewer())?.kind).toBe("admin");
    });
});

describe("loadAdventDoors", () => {
    it("never sends content for doors that aren't open", async () => {
        const doors = await loadAdventDoors({ year: 2026, openThrough: 5, locale: "no", now: NOW });
        const json = JSON.stringify(doors);
        expect(json).not.toContain("Title 3");
        expect(json).not.toContain("Title 4");
        expect(json).not.toContain("secret future");

        expect(doors[0]).toMatchObject({ state: "open", content: { title: "Title 1" } });
        expect(doors[1]).toMatchObject({ state: "open", content: null });
        expect(doors[2]).toMatchObject({ state: "timed", unlockAt: "2026-12-05T17:00:00Z" });
        expect(doors[3]).toEqual({ day: 4, state: "passcode", forced: undefined });
        expect(doors[8]).toEqual({ day: 9, state: "future", forced: undefined });
        expect(doors[9]).toMatchObject({ state: "open", content: { title: "opened early" } });
    });

    it("shows everything in admin preview", async () => {
        const doors = await loadAdventDoors({
            year: 2026,
            openThrough: 0,
            locale: "no",
            preview: true,
            now: NOW,
        });
        expect(doors.every((d) => d.state === "open")).toBe(true);
    });

    it("gives admins test content for locked doors, keeping her states", async () => {
        const doors = await loadAdventDoors({
            year: 2026,
            openThrough: 5,
            locale: "no",
            forAdmin: true,
            now: NOW,
        });
        expect(doors[3]).toMatchObject({ state: "passcode", test: { title: "Title 4" } });
        expect(doors[8]).toMatchObject({ state: "future", test: { title: "secret future" } });
        expect(doors[2]).toMatchObject({ state: "timed", test: { title: "Title 3" } });
        expect(doors[1]).toMatchObject({ state: "open", content: null });
        expect(doors[1].test).toBeUndefined();
    });

    it("never gives her test content", async () => {
        const doors = await loadAdventDoors({ year: 2026, openThrough: 5, locale: "no", now: NOW });
        expect(doors.every((d) => d.test === undefined)).toBe(true);
    });
});

describe("tryPasscode", () => {
    const attempt = (code: string, record = true) =>
        tryPasscode({ year: 2026, day: 4, openThrough: 5, code, record, now: NOW });
    const door4 = () => db.tables.advent_door.find((r) => r.day === 4)!;

    it("counts wrong guesses and opens for good on the right one", async () => {
        expect(await attempt("feil")).toEqual({ ok: false, reason: "wrong" });
        expect(door4().passcode_attempts).toBe(1);

        const ok = await attempt("  nordLYS ");
        expect(ok).toMatchObject({ ok: true, content: { title: "Title 4" } });
        expect(door4().passcode_opened_at).toBe(NOW.toISOString());
        expect(door4().passcode_attempts).toBe(2);
    });

    it("doesn't use the door up when an admin tries it", async () => {
        expect(await attempt("nordlys", false)).toMatchObject({ ok: true });
        expect(await attempt("feil", false)).toEqual({ ok: false, reason: "wrong" });
        expect(door4().passcode_opened_at).toBeNull();
        expect(door4().passcode_attempts).toBe(0);
    });

    it("stops after too many tries", async () => {
        door4().passcode_attempts = MAX_PASSCODE_ATTEMPTS;
        expect(await attempt("nordlys")).toEqual({ ok: false, reason: "tooMany" });
    });

    it("admits only 25 concurrent guesses", async () => {
        const results = await Promise.all(Array.from({ length: 100 }, () => attempt("wrong")));
        expect(results.filter((r) => !r.ok && r.reason === "wrong")).toHaveLength(25);
        expect(results.filter((r) => !r.ok && r.reason === "tooMany")).toHaveLength(75);
        expect(door4().passcode_attempts).toBe(25);
        expect(door4().passcode_opened_at).toBeNull();
    });

    it("allows a correct final attempt but rejects guesses competing for that slot", async () => {
        door4().passcode_attempts = 24;
        const results = await Promise.all([attempt("Nordlys"), attempt("wrong")]);
        expect(results[0]).toMatchObject({ ok: true });
        expect(results[1]).toEqual({ ok: false, reason: "tooMany" });
        expect(door4().passcode_attempts).toBe(25);
    });

    it("does not reveal content if a concurrent wrong guess consumes the final attempt", async () => {
        door4().passcode_attempts = 24;
        const results = await Promise.all([attempt("wrong"), attempt("Nordlys")]);
        expect(results).toEqual([
            { ok: false, reason: "wrong" },
            { ok: false, reason: "tooMany" },
        ]);
        expect(door4().passcode_opened_at).toBeNull();
    });

    it("fails closed if reserving an attempt fails, while admins skip the RPC", async () => {
        db.failNext("advent_take_passcode_attempt", "rpc");
        expect(await attempt("Nordlys", false)).toMatchObject({ ok: true });
        expect(door4().passcode_attempts).toBe(0);
        expect(door4().passcode_opened_at).toBeNull();
        await expect(attempt("Nordlys")).rejects.toThrow("Failed to record advent attempt");
        expect(door4().passcode_opened_at).toBeNull();
    });

    it("refuses doors whose day hasn't come", async () => {
        db.tables.advent_door.push(row(12, { passcode: "x" }));
        const result = await tryPasscode({
            year: 2026,
            day: 12,
            openThrough: 5,
            code: "x",
            record: true,
            now: NOW,
        });
        expect(result).toEqual({ ok: false, reason: "unavailable" });
    });
});

describe("setForceOpen", () => {
    it("creates or updates the row", async () => {
        await setForceOpen(2026, 15, true);
        await setForceOpen(2026, 1, true);
        const rows = db.tables.advent_door;
        expect(rows.find((r) => r.day === 15)?.force_open).toBe(true);
        expect(rows.find((r) => r.day === 1)).toMatchObject({ force_open: true, title: "Title 1" });
    });
});
