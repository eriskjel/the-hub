import { describe, expect, it } from "vitest";
import {
    daysUntilChristmasEve,
    isoToOsloLocal,
    nextOsloMidnight,
    osloDate,
    osloLocalToIso,
    unlockedThrough,
} from "../dates";

describe("nextOsloMidnight", () => {
    it.each([
        ["2026-12-01T22:59:59Z", "2026-12-01T23:00:00Z"],
        ["2026-12-01T23:00:00Z", "2026-12-02T23:00:00Z"],
        ["2026-12-31T12:00:00Z", "2026-12-31T23:00:00Z"],
        ["2026-06-01T12:00:00Z", "2026-06-01T22:00:00Z"],
        ["2026-03-28T23:00:00Z", "2026-03-29T22:00:00Z"],
        ["2026-10-24T22:00:00Z", "2026-10-25T23:00:00Z"],
    ])("finds the next Oslo midnight after %s", (now, expected) => {
        expect(nextOsloMidnight(new Date(now))).toEqual(new Date(expected));
    });
});

describe("osloDate", () => {
    it("uses Oslo time, not UTC", () => {
        // 23:30 UTC on 30 Nov is already 1 Dec in Oslo (UTC+1)
        expect(osloDate(new Date("2026-11-30T23:30:00Z"))).toEqual({
            year: 2026,
            month: 12,
            day: 1,
        });
        expect(osloDate(new Date("2026-11-30T22:59:00Z")).day).toBe(30);
    });
});

describe("unlockedThrough", () => {
    it("keeps every door shut before December", () => {
        expect(unlockedThrough(2026, { year: 2026, month: 11, day: 30 })).toBe(0);
        expect(unlockedThrough(2026, { year: 2025, month: 12, day: 20 })).toBe(0);
    });

    it("opens one door per day in December", () => {
        expect(unlockedThrough(2026, { year: 2026, month: 12, day: 1 })).toBe(1);
        expect(unlockedThrough(2026, { year: 2026, month: 12, day: 13 })).toBe(13);
    });

    it("opens all doors from Christmas Eve on", () => {
        expect(unlockedThrough(2026, { year: 2026, month: 12, day: 24 })).toBe(24);
        expect(unlockedThrough(2026, { year: 2026, month: 12, day: 31 })).toBe(24);
        expect(unlockedThrough(2026, { year: 2027, month: 1, day: 5 })).toBe(24);
    });
});

describe("daysUntilChristmasEve", () => {
    it("counts whole days", () => {
        expect(daysUntilChristmasEve(2026, { year: 2026, month: 12, day: 1 })).toBe(23);
        expect(daysUntilChristmasEve(2026, { year: 2026, month: 12, day: 24 })).toBe(0);
        expect(daysUntilChristmasEve(2026, { year: 2026, month: 12, day: 28 })).toBe(0);
    });
});

describe("Oslo datetime-local conversion", () => {
    it("reads winter and summer times as Oslo time", () => {
        expect(osloLocalToIso("2026-12-13T18:00")).toBe("2026-12-13T17:00:00.000Z");
        expect(osloLocalToIso("2026-07-01T12:30")).toBe("2026-07-01T10:30:00.000Z");
    });

    it("rejects values that aren't real times", () => {
        expect(osloLocalToIso("")).toBeNull();
        expect(osloLocalToIso("2026-03-29T02:30")).toBeNull();
        expect(osloLocalToIso("2026-02-30T10:00")).toBeNull();
        expect(osloLocalToIso("2026-12-13 18:00")).toBeNull();
    });

    it("round-trips through the form value", () => {
        expect(isoToOsloLocal("2026-12-13T17:00:00Z")).toBe("2026-12-13T18:00");
        expect(isoToOsloLocal("2026-07-01T10:30:00+00:00")).toBe("2026-07-01T12:30");
        expect(isoToOsloLocal(osloLocalToIso("2026-12-24T00:00")!)).toBe("2026-12-24T00:00");
    });
});
