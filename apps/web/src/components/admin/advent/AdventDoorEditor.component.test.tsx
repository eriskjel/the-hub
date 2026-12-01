import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AdminDoor } from "@/lib/advent/admin.server";
import messages from "@/messages/en.json";

const { save, upload, changeHerDoor, refresh, router } = vi.hoisted(() => {
    const refresh = vi.fn();
    return { save: vi.fn(), upload: vi.fn(), changeHerDoor: vi.fn(), refresh, router: { refresh } };
});
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/advent/admin.actions", () => ({
    saveAdventDoor: save,
    prepareAdventImageUpload: upload,
    changeHerAdventDoor: changeHerDoor,
}));
vi.mock("@/utils/supabase/client", () => ({ createClient: vi.fn() }));
import AdventDoorEditor from "./AdventDoorEditor";

const door: AdminDoor = {
    day: 13,
    exists: false,
    version: "version-0",
    title: "",
    body: "",
    imagePath: null,
    imageUrl: null,
    linkUrl: null,
    linkLabel: null,
    unlockAt: null,
    passcode: null,
    passcodeOpenedAt: null,
    passcodeAttempts: 0,
    forceOpen: false,
    herState: "future",
};

beforeEach(() => {
    (globalThis as unknown as { __setIntl: (options: { messages: unknown }) => void }).__setIntl({
        messages,
    });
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
    save.mockResolvedValue({ ok: true, version: "version-1", imagePath: null });
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.clearAllMocks();
});

it("tests an unsaved door's current text and link, then returns to the intact form without saving", () => {
    render(<AdventDoorEditor door={door} />);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Spa day" } });
    fireEvent.change(screen.getByLabelText("Text"), { target: { value: "Bring a swimsuit" } });
    fireEvent.change(screen.getByLabelText("Button text"), { target: { value: "Book here" } });
    fireEvent.change(screen.getByLabelText("Button link"), {
        target: { value: "https://example.com/spa" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Test this door" }));
    const preview = within(screen.getByRole("dialog"));
    expect(preview.getByRole("heading", { name: "Spa day" })).toBeVisible();
    expect(preview.getByText("Bring a swimsuit")).toBeVisible();
    expect(preview.getByRole("link", { name: "Book here" })).toHaveAttribute(
        "href",
        "https://example.com/spa"
    );
    expect(preview.getByText(messages.admin.advent.editor.draftTest)).toBeVisible();
    fireEvent.click(preview.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Title")).toHaveValue("Spa day");
    expect(save).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
    expect(changeHerDoor).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
});

it("checks the draft passcode without submitting the editor or using her attempts", () => {
    render(
        <AdventDoorEditor
            door={{
                ...door,
                passcode: "old code",
                passcodeAttempts: 25,
                passcodeOpenedAt: "2026-12-01T00:00:00Z",
            }}
        />
    );
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Secret gift" } });
    fireEvent.change(screen.getByLabelText("Passcode"), { target: { value: "Nordlys" } });
    fireEvent.click(screen.getByRole("button", { name: "Test this door" }));
    const preview = within(screen.getByRole("dialog"));
    const code = preview.getByRole("textbox");
    fireEvent.change(code, { target: { value: "old code" } });
    fireEvent.click(preview.getByRole("button", { name: messages.advent.unlock }));
    expect(preview.getByRole("alert")).toHaveTextContent(messages.advent.wrong);
    fireEvent.change(code, { target: { value: " NORDLYS " } });
    fireEvent.click(preview.getByRole("button", { name: messages.advent.unlock }));
    expect(preview.getByRole("heading", { name: "Secret gift" })).toBeVisible();
    expect(save).not.toHaveBeenCalled();
    expect(changeHerDoor).not.toHaveBeenCalled();
});

it("previews a draft timer, lets the admin skip it, and preserves its passcode step", () => {
    render(<AdventDoorEditor door={door} />);
    fireEvent.change(screen.getByLabelText("Not before"), {
        target: { value: "2099-12-13T18:00" },
    });
    fireEvent.change(screen.getByLabelText("Passcode"), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: "Test this door" }));
    const preview = within(screen.getByRole("dialog"));
    expect(preview.getByText(/18:00/)).toBeVisible();
    fireEvent.click(preview.getByRole("button", { name: "Skip timer" }));
    expect(preview.getByRole("textbox")).toBeVisible();
    expect(save).not.toHaveBeenCalled();
});

it("marks the submitted values saved without a remount and lets an old value be saved again", async () => {
    render(<AdventDoorEditor door={door} />);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Saved gift" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "" } });
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
});

it("keeps edits made during a save when refreshed props arrive", async () => {
    let finish!: (value: { ok: true; version: string; imagePath: null }) => void;
    save.mockReturnValueOnce(
        new Promise((resolve) => {
            finish = resolve;
        })
    );
    const { rerender } = render(<AdventDoorEditor door={door} />);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "First edit" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Second edit" } });
    await act(async () => finish({ ok: true, version: "version-1", imagePath: null }));
    rerender(<AdventDoorEditor door={{ ...door, title: "First edit" }} />);
    expect(screen.getByLabelText("Title")).toHaveValue("Second edit");
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
});

it("ignores a queued close event for a reopened dialog and handles an actual close", () => {
    render(<AdventDoorEditor door={door} />);
    fireEvent.click(screen.getByRole("button", { name: "Test this door" }));
    const preview = screen.getByRole("dialog") as HTMLDialogElement;
    fireEvent(preview, new Event("close"));
    expect(screen.getByRole("dialog")).toBeVisible();
    preview.close();
    fireEvent(preview, new Event("close"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("keeps the draft and explains a stale save without refreshing over it", async () => {
    save.mockResolvedValueOnce({ ok: false, conflict: true, errors: null });
    render(<AdventDoorEditor door={door} />);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "My draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
        messages.admin.advent.editor.conflict
    );
    expect(screen.getByLabelText("Title")).toHaveValue("My draft");
    expect(save).toHaveBeenCalledWith(
        13,
        expect.objectContaining({ title: "My draft" }),
        "version-0"
    );
    expect(refresh).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
});

it("uses the returned version and published image path on the next save", async () => {
    const uploaded = "2026/13-aaaaaaaa.jpg";
    const published = "2026/13-bbbbbbbb.jpg";
    save.mockResolvedValueOnce({ ok: true, version: "version-1", imagePath: published });
    render(
        <AdventDoorEditor
            door={{ ...door, imagePath: uploaded, imageUrl: "https://example.com/photo.jpg" }}
        />
    );
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "First" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Second" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
        expect(save).toHaveBeenLastCalledWith(
            13,
            expect.objectContaining({ imagePath: published, title: "Second" }),
            "version-1"
        )
    );
});
