"use client";

import {
    type CSSProperties,
    type FormEvent,
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
    useTransition,
} from "react";
import { Check, Clock, FlaskConical, KeyRound, Lock } from "lucide-react";
import type { Door, DoorContent } from "@/lib/advent/calendar.server";
import { useAdventRefresh } from "@/lib/advent/useAdventRefresh";
import { unlockWithPasscode } from "./actions";
import styles from "./advent.module.css";

export type AdventLabels = {
    door: Record<number, string>;
    opensIn: Record<number, string>;
    timedHint: Record<number, string>;
    empty: string;
    close: string;
    today: string;
    passcodeTitle: string;
    passcodeHint: string;
    passcodePlaceholder: string;
    unlock: string;
    wrong: string;
    tooMany: string;
    adminForced: string;
    adminTest: string;
    adminShowContent: string;
};

/** Scattered, hand-placed order, like a printed calendar. */
const LAYOUT: { day: number; size?: "big" | "wide" | "tall" }[] = [
    { day: 14 },
    { day: 6, size: "big" },
    { day: 19, size: "wide" },
    { day: 2 },
    { day: 11 },
    { day: 9, size: "tall" },
    { day: 24, size: "big" },
    { day: 8 },
    { day: 17, size: "tall" },
    { day: 3, size: "wide" },
    { day: 22 },
    { day: 10 },
    { day: 1 },
    { day: 15 },
    { day: 21, size: "tall" },
    { day: 20 },
    { day: 5 },
    { day: 13, size: "wide" },
    { day: 18 },
    { day: 7 },
    { day: 23 },
    { day: 12 },
    { day: 4 },
    { day: 16 },
];

const TONES = ["cream", "red", "green", "red", "cream", "green"] as const;
const OPEN_ANIMATION_MS = 750;

// --- opened doors, remembered in localStorage --------------------------------

const CHANGE_EVENT = "advent-opened-change";

function readOpened(key: string): string {
    try {
        return localStorage.getItem(key) ?? "";
    } catch {
        return "";
    }
}

function subscribeOpened(notify: () => void) {
    window.addEventListener(CHANGE_EVENT, notify);
    window.addEventListener("storage", notify);
    return () => {
        window.removeEventListener(CHANGE_EVENT, notify);
        window.removeEventListener("storage", notify);
    };
}

const parseDays = (raw: string) => new Set(raw.split(",").filter(Boolean).map(Number));

function useOpenedDoors(storageKey: string) {
    const raw = useSyncExternalStore(
        subscribeOpened,
        () => readOpened(storageKey),
        () => ""
    );
    const opened = useMemo(() => parseDays(raw), [raw]);
    const markOpened = useCallback(
        (day: number) => {
            const next = parseDays(readOpened(storageKey));
            next.add(day);
            try {
                localStorage.setItem(storageKey, [...next].sort((a, b) => a - b).join(","));
            } catch {
                // Private mode etc. The door still opens; it just won't be remembered.
            }
            window.dispatchEvent(new Event(CHANGE_EVENT));
        },
        [storageKey]
    );
    return { opened, markOpened };
}

// --- a clock that ticks once a second, only in the browser --------------------

function subscribeClock(notify: () => void) {
    const id = window.setInterval(notify, 1000);
    return () => window.clearInterval(id);
}
const subscribeNever = () => () => {};
const nowSeconds = () => Math.floor(Date.now() / 1000);
const zero = () => 0;

function useNowSeconds(enabled: boolean): number | null {
    const now = useSyncExternalStore(
        enabled ? subscribeClock : subscribeNever,
        enabled ? nowSeconds : zero,
        zero
    );
    return enabled && now > 0 ? now : null;
}

function formatCountdown(seconds: number): string {
    const d = Math.floor(seconds / 86400);
    const h = Math.floor((seconds % 86400) / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    const pad = (n: number) => String(n).padStart(2, "0");
    return d > 0 ? `${d}d ${pad(h)}:${pad(m)}` : `${pad(h)}:${pad(m)}:${pad(s)}`;
}

function safeHref(url: string | null): string | null {
    if (!url) return null;
    try {
        const u = new URL(url);
        return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
    } catch {
        return null;
    }
}

// --- component ---------------------------------------------------------------

/**
 * `locked` is the admin's view of a door that isn't open for her yet.
 * `test` marks a dry run: the admin sees the content, nothing is saved.
 */
type Modal = { kind: "content" | "passcode" | "locked"; day: number; test?: boolean };

/** The modal tapping `door` shows an admin: what she'd see, as a test. */
function adminModalFor(door: Door): Modal {
    if (door.state === "open") return { kind: "content", day: door.day };
    if (door.state === "passcode") return { kind: "passcode", day: door.day };
    return { kind: "locked", day: door.day };
}

export default function AdventCalendar({
    storageKey,
    doors,
    today,
    isAdmin,
    testDay,
    labels,
}: {
    storageKey: string;
    doors: Door[];
    today: number;
    /**
     * Admin mode: tapping a door is always a test. A locked door shows its
     * content on request and a correct passcode isn't recorded, so nothing
     * the admin does here opens a door for her.
     */
    isAdmin: boolean;
    /** Admin only: start with this door's test open (from the admin page). */
    testDay?: number;
    labels: AdventLabels;
}) {
    const { opened, markOpened } = useOpenedDoors(storageKey);
    const [justOpened, setJustOpened] = useState<number | null>(null);
    const [shaking, setShaking] = useState<number | null>(null);
    const [modal, setModal] = useState<Modal | null>(() =>
        isAdmin && testDay && doors[testDay - 1] ? adminModalFor(doors[testDay - 1]) : null
    );
    // Content unlocked with a passcode during this visit (the server has it from now on).
    const [unlocked, setUnlocked] = useState<Record<number, DoorContent>>({});
    const [passcode, setPasscode] = useState("");
    const [passcodeError, setPasscodeError] = useState<string | null>(null);
    const [pending, startTransition] = useTransition();
    const dialogRef = useRef<HTMLDialogElement>(null);
    const timers = useRef<number[]>([]);

    const hasTimed = doors.some((d) => d.state === "timed");
    const now = useNowSeconds(hasTimed);
    useAdventRefresh(doors, now);

    useEffect(() => {
        const pending = timers.current;
        return () => pending.forEach((t) => window.clearTimeout(t));
    }, []);

    // Native <dialog> gives focus trapping, Esc and a backdrop for free.
    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        if (modal && !dialog.open) dialog.showModal();
        if (!modal && dialog.open) dialog.close();
    }, [modal]);

    const later = (fn: () => void, ms: number) => {
        timers.current.push(window.setTimeout(fn, ms));
    };

    const shake = (day: number) => {
        setShaking(day);
        later(() => setShaking((d) => (d === day ? null : d)), 1800);
    };

    // Prefer the server's content once it reports the door open: its signed
    // image URL is fresh, while the one cached at unlock time expires.
    const contentOf = (door: Door): DoorContent | null | undefined =>
        door.state === "open" ? door.content : unlocked[door.day];

    const openDoor = (day: number) => {
        if (opened.has(day)) {
            setModal({ kind: "content", day });
            return;
        }
        markOpened(day);
        setJustOpened(day);
        later(() => setModal({ kind: "content", day }), OPEN_ANIMATION_MS);
    };

    const onDoor = (door: Door) => {
        if (contentOf(door) !== undefined) return openDoor(door.day);
        if (door.state === "passcode") {
            setPasscode("");
            setPasscodeError(null);
            return setModal({ kind: "passcode", day: door.day });
        }
        if (isAdmin) return setModal({ kind: "locked", day: door.day });
        shake(door.day);
    };

    const submitPasscode = (e: FormEvent) => {
        e.preventDefault();
        if (!modal || !passcode.trim()) return;
        const day = modal.day;
        startTransition(async () => {
            const result = await unlockWithPasscode(day, passcode);
            if (result.ok && isAdmin) {
                // The server checked the code without recording it: show the
                // content as a test and leave the door closed.
                setModal({ kind: "content", day, test: true });
            } else if (result.ok) {
                setUnlocked((u) => ({ ...u, [day]: result.content }));
                setModal(null);
                later(() => openDoor(day), 200);
            } else {
                setPasscodeError(result.reason === "tooMany" ? labels.tooMany : labels.wrong);
            }
        });
    };

    const showTest = (day: number) => setModal({ kind: "content", day, test: true });

    const modalDoor = modal ? doors[modal.day - 1] : null;
    const modalContent = modalDoor ? (modal?.test ? modalDoor.test : contentOf(modalDoor)) : null;
    const testBanner = (
        <p className={styles.testBanner}>
            <FlaskConical size={14} aria-hidden />
            {labels.adminTest}
        </p>
    );
    const href = safeHref(modalContent?.linkUrl ?? null);

    return (
        <>
            <div className={styles.grid}>
                {LAYOUT.map(({ day, size }, i) => {
                    const door = doors[day - 1];
                    const content = contentOf(door);
                    const available = content !== undefined;
                    const isOpen = available && opened.has(day);
                    const isToday = day === today && !isOpen;
                    const tone = TONES[i % TONES.length];
                    const thumb = content?.imageUrl;
                    const remaining =
                        door.state === "timed" && now !== null
                            ? Math.max(0, Math.round(Date.parse(door.unlockAt) / 1000 - now))
                            : null;
                    const hint =
                        door.state === "timed"
                            ? labels.timedHint[day]
                            : door.state === "future"
                              ? labels.opensIn[day]
                              : null;

                    return (
                        <button
                            key={day}
                            type="button"
                            onClick={() => onDoor(door)}
                            aria-label={hint ? `${labels.door[day]}. ${hint}` : labels.door[day]}
                            className={[
                                styles.door,
                                size ? styles[size] : "",
                                styles[tone],
                                door.state === "future" ? styles.locked : styles.unlocked,
                                isOpen ? styles.open : "",
                                isToday ? styles.today : "",
                                // Only while there's content: a door closed again
                                // from the admin page would end the animation hidden.
                                justOpened === day && available ? styles.opening : "",
                                shaking === day ? styles.shake : "",
                            ].join(" ")}
                        >
                            {/* What's behind the door */}
                            <span className={styles.inside} aria-hidden>
                                {thumb ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={thumb} alt="" className={styles.insideImg} />
                                ) : (
                                    <span className={styles.insideStar}>✦</span>
                                )}
                                {isOpen && (
                                    <>
                                        <span className={styles.openedNumber}>{day}</span>
                                        <span className={styles.openedCheck}>
                                            <Check size={11} strokeWidth={3} />
                                        </span>
                                    </>
                                )}
                            </span>

                            {/* The door itself */}
                            <span className={styles.leaf} aria-hidden>
                                <span className={styles.number}>{day}</span>
                                {door.state === "passcode" && !available && (
                                    <span className={styles.badge}>
                                        <KeyRound size={14} />
                                    </span>
                                )}
                                {door.state === "timed" && (
                                    <span className={styles.timer}>
                                        <Clock size={12} />
                                        {remaining !== null ? formatCountdown(remaining) : "··:··"}
                                    </span>
                                )}
                                {door.state === "future" && (
                                    <span className={styles.badge}>
                                        <Lock size={12} />
                                    </span>
                                )}
                                {isAdmin && door.forced && (
                                    <span className={styles.forced}>{labels.adminForced}</span>
                                )}
                                {isToday && available && (
                                    <span className={styles.ribbon}>{labels.today}</span>
                                )}
                                {shaking === day && hint && (
                                    <span className={styles.hint}>{hint}</span>
                                )}
                            </span>
                        </button>
                    );
                })}
            </div>

            <dialog
                ref={dialogRef}
                className={styles.dialog}
                onClose={() => setModal(null)}
                onClick={(e) => {
                    if (e.target === e.currentTarget) setModal(null);
                }}
            >
                {modal?.kind === "content" && modalDoor && (
                    <article
                        className={styles.card}
                        key={`c${modalDoor.day}${modal.test ? "t" : ""}`}
                    >
                        {modal.test && testBanner}
                        <div className={styles.sparkles} aria-hidden>
                            {Array.from({ length: 24 }, (_, i) => (
                                <span key={i} style={{ "--i": i } as CSSProperties} />
                            ))}
                        </div>
                        <p className={styles.cardDay}>{labels.door[modalDoor.day]}</p>
                        {modalContent?.imageUrl && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={modalContent.imageUrl} alt="" className={styles.cardImg} />
                        )}
                        <h2 className={styles.cardTitle}>
                            {modalContent ? modalContent.title : labels.empty}
                        </h2>
                        {modalContent?.body && (
                            <p className={styles.cardBody}>{modalContent.body}</p>
                        )}
                        {href && (
                            <a
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={styles.cardLink}
                            >
                                {modalContent?.linkLabel || href.replace(/^https?:\/\//, "")}
                            </a>
                        )}
                        <div className={styles.cardActions}>
                            <button
                                type="button"
                                className={styles.close}
                                onClick={() => setModal(null)}
                            >
                                {labels.close}
                            </button>
                        </div>
                    </article>
                )}

                {modal?.kind === "passcode" && modalDoor && (
                    <form
                        className={styles.card}
                        onSubmit={submitPasscode}
                        key={`p${modalDoor.day}`}
                    >
                        {isAdmin && testBanner}
                        <p className={styles.cardDay}>{labels.door[modalDoor.day]}</p>
                        <KeyRound className={styles.cardIcon} size={36} aria-hidden />
                        <h2 className={styles.cardTitle}>{labels.passcodeTitle}</h2>
                        <p className={styles.cardBody}>{labels.passcodeHint}</p>
                        <input
                            className={styles.input}
                            value={passcode}
                            onChange={(e) => {
                                setPasscode(e.target.value);
                                setPasscodeError(null);
                            }}
                            placeholder={labels.passcodePlaceholder}
                            autoComplete="off"
                            autoCapitalize="none"
                            spellCheck={false}
                            autoFocus
                            aria-invalid={!!passcodeError}
                        />
                        <p className={styles.error} role="alert">
                            {passcodeError ?? " "}
                        </p>
                        <div className={styles.cardActions}>
                            {isAdmin && (
                                <button
                                    type="button"
                                    className={styles.ghost}
                                    onClick={() => showTest(modalDoor.day)}
                                >
                                    {labels.adminShowContent}
                                </button>
                            )}
                            <button type="submit" className={styles.close} disabled={pending}>
                                {labels.unlock}
                            </button>
                        </div>
                    </form>
                )}

                {modal?.kind === "locked" && modalDoor && (
                    <div className={styles.card} key={`l${modalDoor.day}`}>
                        {testBanner}
                        <p className={styles.cardDay}>{labels.door[modalDoor.day]}</p>
                        <Lock className={styles.cardIcon} size={36} aria-hidden />
                        <p className={styles.cardBody}>
                            {modalDoor.state === "timed"
                                ? labels.timedHint[modalDoor.day]
                                : labels.opensIn[modalDoor.day]}
                        </p>
                        <div className={styles.cardActions}>
                            <button
                                type="button"
                                className={styles.ghost}
                                onClick={() => setModal(null)}
                            >
                                {labels.close}
                            </button>
                            <button
                                type="button"
                                className={styles.close}
                                onClick={() => showTest(modalDoor.day)}
                            >
                                {labels.adminShowContent}
                            </button>
                        </div>
                    </div>
                )}
            </dialog>
        </>
    );
}
