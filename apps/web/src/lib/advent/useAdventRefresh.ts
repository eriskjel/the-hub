"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import type { Door } from "./calendar.server";
import { nextOsloMidnight } from "./dates";

export function useAdventRefresh(doors: Door[], nowSeconds: number | null) {
    const router = useRouter();
    const lastTimedRefresh = useRef<number | null>(null);

    useEffect(() => {
        let midnightTimer: ReturnType<typeof setTimeout>;
        const refreshVisible = () => {
            if (document.visibilityState === "visible") router.refresh();
        };
        const scheduleMidnight = () => {
            const now = new Date();
            midnightTimer = setTimeout(
                () => {
                    refreshVisible();
                    scheduleMidnight();
                },
                nextOsloMidnight(now).getTime() - now.getTime() + 1000
            );
        };
        const onVisibility = () => {
            refreshVisible();
            clearTimeout(midnightTimer);
            scheduleMidnight();
        };
        scheduleMidnight();
        document.addEventListener("visibilitychange", onVisibility);
        return () => {
            clearTimeout(midnightTimer);
            document.removeEventListener("visibilitychange", onVisibility);
        };
    }, [router]);

    useEffect(() => {
        if (nowSeconds === null || document.visibilityState !== "visible") return;
        const overdue = doors.some(
            (door) => door.state === "timed" && Date.parse(door.unlockAt) / 1000 <= nowSeconds
        );
        if (!overdue) {
            lastTimedRefresh.current = null;
            return;
        }
        // A fast device clock can trigger a refresh before the server unlocks
        // the door. Keep retrying, but share one request across all overdue doors.
        if (lastTimedRefresh.current === null || nowSeconds - lastTimedRefresh.current >= 5) {
            lastTimedRefresh.current = nowSeconds;
            router.refresh();
        }
    }, [nowSeconds, doors, router]);
}
