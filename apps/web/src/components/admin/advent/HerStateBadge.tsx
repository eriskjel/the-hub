import { useTranslations } from "next-intl";
import type { AdminDoor } from "@/lib/advent/admin.server";

/** What she sees for this door right now. */
export default function HerStateBadge({ door }: { door: AdminDoor }) {
    const t = useTranslations("admin.advent.herState");
    const opened = door.herState === "open";
    return (
        <span
            className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] ${
                opened
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                    : "bg-surface-subtle text-muted"
            }`}
        >
            {t(door.herState)}
        </span>
    );
}
