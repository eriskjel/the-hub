import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Door } from "../calendar.server";
import AdventCalendar, {
    type AdventLabels,
} from "@/app/[locale]/(protected)/advent/AdventCalendar";

const { unlock } = vi.hoisted(() => ({ unlock: vi.fn() }));
vi.mock("@/app/[locale]/(protected)/advent/actions", () => ({ unlockWithPasscode: unlock }));
vi.mock("../useAdventRefresh", () => ({ useAdventRefresh: vi.fn() }));

const perDay = Object.fromEntries(Array.from({ length: 24 }, (_, i) => [i + 1, `Door ${i + 1}`]));
const labels: AdventLabels = {
    door: perDay,
    opensIn: perDay,
    timedHint: perDay,
    empty: "Empty",
    close: "Close",
    today: "Today",
    passcodeTitle: "Passcode",
    passcodeHint: "Enter code",
    passcodePlaceholder: "Code",
    unlock: "Unlock",
    wrong: "Wrong",
    tooMany: "Too many",
    unlockFailed: "Try again",
    adminForced: "Forced",
    adminTest: "Test — nothing changes",
    adminShowContent: "Show content",
};
const content = { title: "Gift", body: "Surprise", imageUrl: null, linkUrl: null, linkLabel: null };
const doors = (door: Door): Door[] =>
    Array.from({ length: 24 }, (_, i) =>
        i + 1 === door.day ? door : { day: i + 1, state: "future", test: null }
    );
beforeEach(() => {
    localStorage.clear();
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
        configurable: true,
        value: function (this: HTMLDialogElement) {
            this.open = true;
        },
    });
    Object.defineProperty(HTMLDialogElement.prototype, "close", {
        configurable: true,
        value: function (this: HTMLDialogElement) {
            this.open = false;
        },
    });
});
afterEach(() => {
    vi.useRealTimers();
    cleanup();
    vi.clearAllMocks();
});

it("treats an available door as an admin test without recording an opened marker", () => {
    render(
        <AdventCalendar
            storageKey="advent-test"
            doors={doors({ day: 13, state: "open", content })}
            today={13}
            isAdmin
            labels={labels}
        />
    );
    fireEvent.click(screen.getByRole("button", { name: "Door 13" }));
    expect(screen.getByRole("heading", { name: "Gift" })).toBeVisible();
    expect(screen.getByText(labels.adminTest)).toBeVisible();
    expect(localStorage.getItem("advent-test")).toBeNull();
    expect(unlock).not.toHaveBeenCalled();
});

it("shows a locked door's test content without unlocking or recording it", () => {
    render(
        <AdventCalendar
            storageKey="advent-test"
            doors={doors({ day: 13, state: "future", test: content })}
            today={1}
            isAdmin
            testDay={13}
            labels={labels}
        />
    );
    fireEvent.click(screen.getByRole("button", { name: "Show content" }));
    expect(screen.getByRole("heading", { name: "Gift" })).toBeVisible();
    expect(localStorage.getItem("advent-test")).toBeNull();
    expect(unlock).not.toHaveBeenCalled();
});

it("reports passcode network failures and permits a subsequent successful test", async () => {
    unlock.mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce({ ok: true, content });
    render(
        <AdventCalendar
            storageKey="advent-test"
            doors={doors({ day: 13, state: "passcode", test: content })}
            today={13}
            isAdmin
            testDay={13}
            labels={labels}
        />
    );
    fireEvent.change(screen.getByPlaceholderText("Code"), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
    expect(await screen.findByText("Try again")).toBeVisible();
    expect(unlock).toHaveBeenCalledTimes(1);
    // The error can render before the async transition re-enables submission.
    await waitFor(() => expect(screen.getByRole("button", { name: "Unlock" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
    await waitFor(() => expect(unlock).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("heading", { name: "Gift" })).toBeVisible();
    expect(screen.getByText(labels.adminTest)).toBeVisible();
    expect(localStorage.getItem("advent-test")).toBeNull();
});

it("does not allow a recipient to use the admin test query or see future content", () => {
    render(
        <AdventCalendar
            storageKey="advent-test"
            doors={doors({ day: 13, state: "future" })}
            today={1}
            isAdmin={false}
            testDay={13}
            labels={labels}
        />
    );
    fireEvent.click(screen.getByRole("button", { name: "Door 13. Door 13" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText("Show content")).not.toBeInTheDocument();
    expect(unlock).not.toHaveBeenCalled();
});

it("asks for the passcode again once a refresh shows the door was relocked", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    unlock.mockResolvedValueOnce({ ok: true, content });
    const locked = () => doors({ day: 13, state: "passcode" });
    const calendar = (list: Door[]) => (
        <AdventCalendar
            storageKey="advent-test"
            doors={list}
            today={13}
            isAdmin={false}
            labels={labels}
        />
    );
    const { rerender } = render(calendar(locked()));
    const door13 = () => screen.getAllByRole("button", { name: /^Door 13/ })[0];
    fireEvent.click(door13());
    fireEvent.change(screen.getByPlaceholderText("Code"), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
    await waitFor(() => expect(unlock).toHaveBeenCalledTimes(1));
    // Skip the pause before opening and the door animation.
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(screen.getByRole("heading", { name: "Gift" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    // Until a refresh arrives, the unlocked content stays available.
    fireEvent.click(door13());
    expect(await screen.findByRole("heading", { name: "Gift" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    // The admin relocked it: the refreshed list still says passcode.
    rerender(calendar(locked()));
    fireEvent.click(door13());
    expect(screen.getByPlaceholderText("Code")).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Gift" })).not.toBeInTheDocument();
});

it("switches an open door back to the passcode prompt when it is relocked while shown", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    unlock.mockResolvedValueOnce({ ok: true, content });
    const locked = () => doors({ day: 13, state: "passcode" });
    const calendar = (list: Door[]) => (
        <AdventCalendar
            storageKey="advent-test"
            doors={list}
            today={13}
            isAdmin={false}
            labels={labels}
        />
    );
    const { rerender } = render(calendar(locked()));
    fireEvent.click(screen.getAllByRole("button", { name: /^Door 13/ })[0]);
    fireEvent.change(screen.getByPlaceholderText("Code"), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
    await waitFor(() => expect(unlock).toHaveBeenCalledTimes(1));
    // Skip the pause before opening and the door animation.
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(screen.getByRole("heading", { name: "Gift" })).toBeVisible();

    rerender(calendar(locked()));
    expect(screen.getByPlaceholderText("Code")).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Gift" })).not.toBeInTheDocument();
    expect(screen.queryByText("Empty")).not.toBeInTheDocument();
});
