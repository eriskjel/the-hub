"use server";

import {
    adventToday,
    adventYear,
    getAdventViewer,
    type PasscodeResult,
    tryPasscode,
} from "@/lib/advent/calendar.server";
import { unlockedThrough } from "@/lib/advent/dates";

export async function unlockWithPasscode(day: number, code: string): Promise<PasscodeResult> {
    const viewer = await getAdventViewer();
    if (!viewer) return { ok: false, reason: "unavailable" };
    if (typeof code !== "string" || code.length > 200) return { ok: false, reason: "wrong" };

    const today = adventToday();
    const year = adventYear(today);
    return tryPasscode({
        year,
        day,
        openThrough: unlockedThrough(year, today),
        code,
        // An admin trying the code checks it without using the door up.
        record: viewer.kind === "recipient",
    });
}
