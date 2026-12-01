import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Playfair_Display } from "next/font/google";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/routing";
import {
    adventToday,
    adventYear,
    getAdventViewer,
    loadAdventDoors,
} from "@/lib/advent/calendar.server";
import {
    ADVENT_DOORS,
    daysUntilChristmasEve,
    daysUntilDecember,
    unlockedThrough,
} from "@/lib/advent/dates";
import AdventCalendar, { type AdventLabels } from "./AdventCalendar";
import Snowfall from "./Snowfall";
import styles from "./advent.module.css";

export const dynamic = "force-dynamic";

const display = Playfair_Display({
    subsets: ["latin"],
    weight: ["400", "700", "900"],
    style: ["normal", "italic"],
    variable: "--font-advent",
});

export const metadata: Metadata = {
    title: "Julekalender",
    robots: { index: false, follow: false },
};

export default async function AdventPage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ preview?: string; test?: string }>;
}) {
    const { locale: rawLocale } = await params;
    const locale = isLocale(rawLocale) ? rawLocale : DEFAULT_LOCALE;
    setRequestLocale(locale);

    // Signed in (the protected layout checks that), but not her and not an admin.
    const viewer = await getAdventViewer();
    if (!viewer) notFound();

    const t = await getTranslations({ locale, namespace: "advent" });
    const today = adventToday();
    const year = adventYear(today);
    const isAdmin = viewer.kind === "admin";
    const query = await searchParams;
    const preview = isAdmin && query.preview === "1";
    const testDay = isAdmin && !preview ? Number(query.test) || undefined : undefined;
    const openThrough = unlockedThrough(year, today);
    const doors = await loadAdventDoors({ year, openThrough, locale, preview, forAdmin: isAdmin });
    const greeting = process.env.ADVENT_GREETING?.trim();

    const perDoor = (fn: (day: number) => string) =>
        Object.fromEntries(Array.from({ length: ADVENT_DOORS }, (_, i) => [i + 1, fn(i + 1)]));

    const labels: AdventLabels = {
        door: perDoor((day) => t("door", { day })),
        opensIn: perDoor((day) => t("opensIn", { count: daysUntilDecember(year, day, today) })),
        timedHint: Object.fromEntries(
            doors.map((d) => [
                d.day,
                d.state === "timed" ? t("timedHint", { time: d.unlockLabel }) : "",
            ])
        ),
        empty: t("empty"),
        close: t("close"),
        today: t("today"),
        passcodeTitle: t("passcodeTitle"),
        passcodeHint: t("passcodeHint"),
        passcodePlaceholder: t("passcodePlaceholder"),
        unlock: t("unlock"),
        wrong: t("wrong"),
        tooMany: t("tooMany"),
        adminForced: t("adminForced"),
        adminTest: t("adminTest"),
        adminShowContent: t("adminShowContent"),
    };

    return (
        <div className={`${display.variable} ${styles.page}`}>
            <Snowfall />
            <main className={styles.main}>
                {isAdmin && (
                    <nav className={styles.adminBar}>
                        <span>{preview ? t("adminPreviewing") : t("adminViewing")}</span>
                        <a href={preview ? "?" : "?preview=1"}>
                            {preview ? t("adminSeeAsHer") : t("adminPreview")}
                        </a>
                        <a href={`/${locale}/admin/advent`}>{t("adminEdit")}</a>
                    </nav>
                )}

                <header className={styles.header}>
                    <p className={styles.year}>{year}</p>
                    <h1 className={styles.title}>{t("title")}</h1>
                    {greeting && <p className={styles.greeting}>{greeting}</p>}
                    <p className={styles.countdown}>
                        {openThrough === 0
                            ? t("notYet")
                            : t("daysLeft", { count: daysUntilChristmasEve(year, today) })}
                    </p>
                </header>

                <AdventCalendar
                    storageKey={`advent-opened-${year}`}
                    doors={doors}
                    today={openThrough}
                    isAdmin={isAdmin && !preview}
                    testDay={testDay}
                    labels={labels}
                />
            </main>
        </div>
    );
}
