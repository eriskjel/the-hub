export const ADVENT_TIME_ZONE = "Europe/Oslo";
export const ADVENT_DOORS = 24;

export type CalendarDate = { year: number; month: number; day: number };

/** The calendar date in Oslo at the given instant. */
export function osloDate(now: Date = new Date()): CalendarDate {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: ADVENT_TIME_ZONE,
        year: "numeric",
        month: "numeric",
        day: "numeric",
    }).formatToParts(now);
    const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
    return { year: get("year"), month: get("month"), day: get("day") };
}

/** Next midnight in Oslo, including the change between winter and summer time. */
export function nextOsloMidnight(now: Date = new Date()): Date {
    const today = osloDate(now);
    const utcMidnight = Date.UTC(today.year, today.month - 1, today.day + 1);
    // At UTC midnight Oslo is 01:00 or 02:00. Its offset is the same as at
    // local midnight: Oslo's daylight-saving transitions happen later at night.
    const hour = Number(
        new Intl.DateTimeFormat("en-GB", {
            timeZone: ADVENT_TIME_ZONE,
            hour: "2-digit",
            hourCycle: "h23",
        }).format(new Date(utcMidnight))
    );
    return new Date(utcMidnight - hour * 3_600_000);
}

/**
 * How many doors of `year`'s calendar are open on `today`:
 * 0 before December, the day of the month during 1–24 December,
 * and all 24 after that.
 */
export function unlockedThrough(year: number, today: CalendarDate): number {
    if (today.year < year) return 0;
    if (today.year > year) return ADVENT_DOORS;
    if (today.month < 12) return 0;
    return Math.min(today.day, ADVENT_DOORS);
}

/** Whole days from `today` until `day` December of `year` (never negative). */
export function daysUntilDecember(year: number, day: number, today: CalendarDate): number {
    const ms = Date.UTC(year, 11, day) - Date.UTC(today.year, today.month - 1, today.day);
    return Math.max(0, Math.round(ms / 86_400_000));
}

/** Days until Christmas Eve (0 on and after the 24th). */
export function daysUntilChristmasEve(year: number, today: CalendarDate): number {
    return daysUntilDecember(year, 24, today);
}
