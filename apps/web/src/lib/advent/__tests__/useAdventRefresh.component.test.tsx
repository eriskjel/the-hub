import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Door } from "../calendar.server";

const { refresh, router } = vi.hoisted(() => {
    const refresh = vi.fn();
    return { refresh, router: { refresh } };
});
vi.mock("next/navigation", () => ({ useRouter: () => router }));
import { useAdventRefresh } from "../useAdventRefresh";

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T22:59:58Z"));
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.clearAllMocks();
});

it("refreshes just after Oslo midnight on successive days without timed doors", () => {
    renderHook(() => useAdventRefresh([{ day: 2, state: "future" }], null));
    act(() => vi.advanceTimersByTime(2999));
    expect(refresh).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(refresh).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(86_400_000));
    expect(refresh).toHaveBeenCalledTimes(2);
});

it("refreshes when returning to a hidden tab, and removes timers and listeners", () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    const { unmount } = renderHook(() => useAdventRefresh([], null));
    act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
        vi.advanceTimersByTime(3000);
    });
    expect(refresh).not.toHaveBeenCalled();
    visibility.mockReturnValue("visible");
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(refresh).toHaveBeenCalledTimes(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(refresh).toHaveBeenCalledTimes(1);
});

it("retries overdue doors every five seconds until the server unlocks them", () => {
    const unlockAt = "2026-12-01T22:00:00Z";
    const unlockSecond = Date.parse(unlockAt) / 1000;
    const doors: Door[] = [1, 2].map((day) => ({ day, state: "timed", unlockAt, unlockLabel: "" }));
    const { rerender } = renderHook(
        ({ doors, now }: { doors: Door[]; now: number | null }) => useAdventRefresh(doors, now),
        { initialProps: { doors, now: null } as { doors: Door[]; now: number | null } }
    );
    expect(refresh).not.toHaveBeenCalled();
    rerender({ doors, now: unlockSecond - 1 });
    expect(refresh).not.toHaveBeenCalled();
    rerender({ doors, now: unlockSecond });
    expect(refresh).toHaveBeenCalledTimes(1);
    // The response still says timed, e.g. the device clock is ahead of the server.
    rerender({ doors: [...doors], now: unlockSecond });
    rerender({ doors: [...doors], now: unlockSecond + 4 });
    expect(refresh).toHaveBeenCalledTimes(1);
    rerender({ doors, now: unlockSecond + 5 });
    expect(refresh).toHaveBeenCalledTimes(2);
    rerender({ doors, now: unlockSecond + 10 });
    expect(refresh).toHaveBeenCalledTimes(3);
    const open: Door[] = doors.map(({ day }) => ({ day, state: "open", content: null }));
    rerender({ doors: open, now: unlockSecond + 15 });
    rerender({ doors: open, now: null });
    expect(refresh).toHaveBeenCalledTimes(3);
});
