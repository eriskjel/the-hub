import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { CalendarClock, Clock, Eye, KeyRound, Pencil, Sparkles } from "lucide-react";
import { AdminPage } from "@/components/admin/AdminPage";
import { requireAdmin } from "@/lib/auth/requireAdmin.server";
import HerStateBadge from "@/components/admin/advent/HerStateBadge";
import { loadAdminDoors } from "@/lib/advent/admin.server";
import { adventToday, adventYear } from "@/lib/advent/calendar.server";
import { unlockedThrough } from "@/lib/advent/dates";

export const dynamic = "force-dynamic";

const OSLO_TZ = "Europe/Oslo";

export default async function AdminAdventPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    // The admin layout doesn't re-run on client navigation, so check here too.
    await requireAdmin(locale);
    const t = await getTranslations("admin.advent");
    const today = adventToday();
    const year = adventYear(today);
    const doors = await loadAdminDoors({ year, openThrough: unlockedThrough(year, today) });
    const filled = doors.filter((d) => d.exists && d.title).length;
    const formatTime = (iso: string) =>
        new Date(iso).toLocaleString(locale, {
            day: "numeric",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
            timeZone: OSLO_TZ,
        });

    return (
        <AdminPage
            title={t("title", { year })}
            description={t("description", { filled, total: doors.length })}
            actions={
                <Link
                    href={`/${locale}/advent`}
                    className="bg-primary/15 text-primary hover:bg-primary/25 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium"
                >
                    <Eye className="h-4 w-4" aria-hidden />
                    {t("seeCalendar")}
                </Link>
            }
        >
            <ol className="border-border bg-surface divide-border divide-y rounded-2xl border">
                {doors.map((door) => (
                    <li
                        key={door.day}
                        className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3"
                    >
                        <span className="text-muted w-7 text-right font-mono text-sm tabular-nums">
                            {door.day}
                        </span>
                        <span className="min-w-0 flex-1 basis-40">
                            <span
                                className={`block truncate ${door.title ? "font-medium" : "text-muted italic"}`}
                            >
                                {door.title || t("emptyDoor")}
                            </span>
                            <span className="text-muted flex flex-wrap gap-x-3 text-xs">
                                <span className="inline-flex items-center gap-1">
                                    <CalendarClock className="h-3 w-3" aria-hidden />
                                    {t("opensOn", { day: door.day })}
                                </span>
                                {door.unlockAt && (
                                    <span className="inline-flex items-center gap-1">
                                        <Clock className="h-3 w-3" aria-hidden />
                                        {formatTime(door.unlockAt)}
                                    </span>
                                )}
                                {door.passcode && (
                                    <span className="inline-flex items-center gap-1">
                                        <KeyRound className="h-3 w-3" aria-hidden />
                                        {t("hasPasscode")}
                                    </span>
                                )}
                                {door.forceOpen && (
                                    <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                                        <Sparkles className="h-3 w-3" aria-hidden />
                                        {t("forced")}
                                    </span>
                                )}
                            </span>
                        </span>
                        <HerStateBadge door={door} />
                        <span className="flex gap-1">
                            <Link
                                href={`/${locale}/admin/advent/${door.day}`}
                                className="text-muted hover:bg-surface-light hover:text-foreground inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium"
                            >
                                <Pencil className="h-3.5 w-3.5" aria-hidden />
                                {t("edit")}
                            </Link>
                            <Link
                                href={`/${locale}/advent?test=${door.day}`}
                                className="text-muted hover:bg-surface-light hover:text-foreground inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium"
                            >
                                {t("test")}
                            </Link>
                        </span>
                    </li>
                ))}
            </ol>
        </AdminPage>
    );
}
