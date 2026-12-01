"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Clock, FlaskConical, KeyRound } from "lucide-react";
import AdventContentCard from "@/app/[locale]/(protected)/advent/AdventContentCard";
import styles from "@/app/[locale]/(protected)/advent/advent.module.css";
import type { DoorInput } from "@/lib/advent/admin.server";
import { ADVENT_TIME_ZONE, osloLocalToIso } from "@/lib/advent/dates";
import { formatCountdown, useNowSeconds } from "@/lib/advent/countdown";

/** A local rehearsal of the form. No server actions, storage writes or navigation. */
export default function AdventDraftPreview({
    day,
    input,
    imageUrl,
    onClose,
}: {
    day: number;
    input: DoorInput;
    imageUrl: string | null;
    onClose: () => void;
}) {
    const t = useTranslations("advent");
    const editor = useTranslations("admin.advent.editor");
    const locale = useLocale();
    const dialog = useRef<HTMLDialogElement>(null);
    const unlockAt = input.unlockAt ? osloLocalToIso(input.unlockAt) : null;
    const now = useNowSeconds(!!unlockAt);
    const [skipTimer, setSkipTimer] = useState(false);
    const [showContent, setShowContent] = useState(false);
    const [code, setCode] = useState("");
    const [wrong, setWrong] = useState(false);
    const remaining =
        unlockAt && now !== null ? Math.max(0, Math.ceil(Date.parse(unlockAt) / 1000 - now)) : 0;
    const timed = !!unlockAt && !skipTimer && (now === null || remaining > 0);
    const passcode = input.passcode.trim();

    useEffect(() => {
        const element = dialog.current;
        element?.showModal();
        return () => element?.close();
    }, []);

    const submitCode = (event: FormEvent) => {
        event.preventDefault();
        const normalise = (value: string) => value.trim().toLowerCase().normalize("NFC");
        if (normalise(code) === normalise(passcode)) setShowContent(true);
        else setWrong(true);
    };
    const banner = (
        <p className={styles.testBanner}>
            <FlaskConical size={14} aria-hidden />
            {editor("draftTest")}
        </p>
    );

    return (
        <dialog
            ref={dialog}
            className={styles.dialog}
            aria-label={editor("test")}
            onClose={(event) => {
                // Strict Mode can close and reopen the dialog before its queued close event.
                if (!event.currentTarget.open) onClose();
            }}
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            {showContent || (!timed && !passcode) ? (
                <AdventContentCard
                    content={{
                        title: input.title.trim(),
                        body: input.body.trimEnd(),
                        imageUrl: input.imagePath ? imageUrl : null,
                        linkUrl: input.linkUrl.trim() || null,
                        linkLabel: input.linkLabel.trim() || null,
                    }}
                    dayLabel={t("door", { day })}
                    empty={t("empty")}
                    close={t("close")}
                    banner={banner}
                    onClose={onClose}
                />
            ) : timed ? (
                <div className={styles.card}>
                    {banner}
                    <p className={styles.cardDay}>{t("door", { day })}</p>
                    <Clock className={styles.cardIcon} size={36} aria-hidden />
                    <p className={styles.cardBody}>
                        {t("timedHint", {
                            time: new Date(unlockAt!).toLocaleString(
                                locale === "no" ? "nb-NO" : "en-GB",
                                {
                                    timeZone: ADVENT_TIME_ZONE,
                                    dateStyle: "medium",
                                    timeStyle: "short",
                                }
                            ),
                        })}
                    </p>
                    <p className={styles.cardTitle}>
                        {now === null ? "··:··" : formatCountdown(remaining)}
                    </p>
                    <div className={styles.cardActions}>
                        <button type="button" className={styles.ghost} onClick={onClose}>
                            {t("close")}
                        </button>
                        <button
                            type="button"
                            className={styles.close}
                            onClick={() => setSkipTimer(true)}
                        >
                            {editor("skipTimer")}
                        </button>
                    </div>
                </div>
            ) : (
                <form className={styles.card} onSubmit={submitCode}>
                    {banner}
                    <p className={styles.cardDay}>{t("door", { day })}</p>
                    <KeyRound className={styles.cardIcon} size={36} aria-hidden />
                    <h2 className={styles.cardTitle}>{t("passcodeTitle")}</h2>
                    <p className={styles.cardBody}>{t("passcodeHint")}</p>
                    <input
                        className={styles.input}
                        value={code}
                        onChange={(e) => {
                            setCode(e.target.value);
                            setWrong(false);
                        }}
                        aria-label={t("passcodePlaceholder")}
                        placeholder={t("passcodePlaceholder")}
                        autoComplete="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        aria-invalid={wrong}
                    />
                    <p className={styles.error} role="alert">
                        {wrong ? t("wrong") : " "}
                    </p>
                    <div className={styles.cardActions}>
                        <button type="button" className={styles.ghost} onClick={onClose}>
                            {t("close")}
                        </button>
                        <button
                            type="button"
                            className={styles.ghost}
                            onClick={() => setShowContent(true)}
                        >
                            {t("adminShowContent")}
                        </button>
                        <button type="submit" className={styles.close} disabled={!code.trim()}>
                            {t("unlock")}
                        </button>
                    </div>
                </form>
            )}
        </dialog>
    );
}
