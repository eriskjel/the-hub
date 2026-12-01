"use client";

import { useState, useTransition, type ReactElement } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/Button";
import type { AdminDoor, HerDoorAction } from "@/lib/advent/admin.server";
import { changeHerAdventDoor } from "@/lib/advent/admin.actions";
import { MAX_PASSCODE_ATTEMPTS } from "@/lib/advent/constants";
import HerStateBadge from "./HerStateBadge";

const OSLO_TZ = "Europe/Oslo";

/**
 * Her side of the door. These are the only buttons that change what she
 * sees (apart from editing content), and each one asks first.
 */
export default function HerDoorPanel({ door }: { door: AdminDoor }): ReactElement {
    const t = useTranslations("admin.advent.her");
    const locale = useLocale();
    const router = useRouter();
    const [confirming, setConfirming] = useState<HerDoorAction | null>(null);
    const [pending, startTransition] = useTransition();

    const run = (action: HerDoorAction) => {
        startTransition(async () => {
            try {
                const { ok } = await changeHerAdventDoor(door.day, action);
                if (!ok) throw new Error();
                toast.success(t(`done.${action}`, { day: door.day }));
                setConfirming(null);
                router.refresh();
            } catch {
                toast.error(t("failed"));
            }
        });
    };

    const formatTime = (iso: string) =>
        new Date(iso).toLocaleString(locale, {
            dateStyle: "medium",
            timeStyle: "short",
            timeZone: OSLO_TZ,
        });

    const actions: { action: HerDoorAction; show: boolean; destructive?: boolean }[] = [
        { action: "open", show: !door.forceOpen && door.herState !== "open" },
        { action: "close", show: door.forceOpen, destructive: true },
        { action: "resetTries", show: !!door.passcode && door.passcodeAttempts > 0 },
        { action: "relock", show: !!door.passcode && !!door.passcodeOpenedAt, destructive: true },
    ];
    const available = actions.filter((a) => a.show);

    return (
        <section className="border-border bg-surface space-y-4 self-start rounded-2xl border p-6">
            <div className="flex items-center justify-between gap-3">
                <h2 className="font-semibold">{t("heading")}</h2>
                <HerStateBadge door={door} />
            </div>
            <p className="text-muted text-sm">{t("intro")}</p>

            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                <dt className="text-muted">{t("forced")}</dt>
                <dd>{door.forceOpen ? t("yes") : t("no")}</dd>
                {door.passcode && (
                    <>
                        <dt className="text-muted">{t("tries")}</dt>
                        <dd>
                            {door.passcodeAttempts}/{MAX_PASSCODE_ATTEMPTS}
                        </dd>
                        <dt className="text-muted">{t("openedWithPasscode")}</dt>
                        <dd>
                            {door.passcodeOpenedAt ? formatTime(door.passcodeOpenedAt) : t("no")}
                        </dd>
                    </>
                )}
            </dl>

            {available.length > 0 && (
                <div className="border-border flex flex-wrap gap-2 border-t pt-4">
                    {available.map(({ action, destructive }) => (
                        <Button
                            key={action}
                            variant={destructive ? "destructive" : "secondary"}
                            disabled={pending}
                            onClick={() => setConfirming(action)}
                        >
                            {t(`actions.${action}`)}
                        </Button>
                    ))}
                </div>
            )}

            {confirming && (
                <div
                    role="alertdialog"
                    aria-labelledby="advent-confirm"
                    className="border-border bg-surface-subtle space-y-3 rounded-lg border p-4"
                >
                    <p id="advent-confirm" className="text-sm">
                        {t(`confirm.${confirming}`, { day: door.day })}
                    </p>
                    <div className="flex gap-2">
                        <Button
                            variant="primary"
                            disabled={pending}
                            onClick={() => run(confirming)}
                        >
                            {t(`actions.${confirming}`)}
                        </Button>
                        <Button disabled={pending} onClick={() => setConfirming(null)}>
                            {t("cancel")}
                        </Button>
                    </div>
                </div>
            )}
        </section>
    );
}
