import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import { AdminPage } from "@/components/admin/AdminPage";
import AdventDoorEditor from "@/components/admin/advent/AdventDoorEditor";
import HerDoorPanel from "@/components/admin/advent/HerDoorPanel";
import { loadAdminDoor } from "@/lib/advent/admin.server";
import { adventToday, adventYear } from "@/lib/advent/calendar.server";
import { unlockedThrough } from "@/lib/advent/dates";

export const dynamic = "force-dynamic";

export default async function AdminAdventDoorPage({
    params,
}: {
    params: Promise<{ locale: string; day: string }>;
}) {
    const { locale, day: rawDay } = await params;
    const t = await getTranslations("admin.advent");
    const today = adventToday();
    const year = adventYear(today);
    const door = await loadAdminDoor({
        year,
        day: Number(rawDay),
        openThrough: unlockedThrough(year, today),
    });
    if (!door) notFound();

    return (
        <AdminPage
            title={t("doorTitle", { day: door.day })}
            eyebrow={
                <Link
                    href={`/${locale}/admin/advent`}
                    className="hover:text-foreground inline-flex items-center gap-1"
                >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
                    {t("title", { year })}
                </Link>
            }
        >
            <div className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                {/* Key by what's stored, so a save or a change elsewhere resets the form. */}
                <AdventDoorEditor
                    key={JSON.stringify([
                        door.title,
                        door.body,
                        door.imagePath,
                        door.linkUrl,
                        door.linkLabel,
                        door.unlockAt,
                        door.passcode,
                    ])}
                    door={door}
                />
                <HerDoorPanel door={door} />
            </div>
        </AdminPage>
    );
}
