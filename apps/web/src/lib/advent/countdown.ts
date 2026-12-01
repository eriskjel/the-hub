"use client";

import { useSyncExternalStore } from "react";

// --- a clock that ticks once a second, only in the browser --------------------

function subscribeClock(notify: () => void) {
    const id = window.setInterval(notify, 1000);
    return () => window.clearInterval(id);
}
const subscribeNever = () => () => {};
const nowSeconds = () => Math.floor(Date.now() / 1000);
const zero = () => 0;

export function useNowSeconds(enabled: boolean): number | null {
    const now = useSyncExternalStore(
        enabled ? subscribeClock : subscribeNever,
        enabled ? nowSeconds : zero,
        zero
    );
    return enabled && now > 0 ? now : null;
}

export function formatCountdown(seconds: number): string {
    const d = Math.floor(seconds / 86400);
    const h = Math.floor((seconds % 86400) / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    const pad = (n: number) => String(n).padStart(2, "0");
    return d > 0 ? `${d}d ${pad(h)}:${pad(m)}` : `${pad(h)}:${pad(m)}:${pad(s)}`;
}
