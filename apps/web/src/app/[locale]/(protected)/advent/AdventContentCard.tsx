import type { CSSProperties, ReactNode } from "react";
import type { DoorContent } from "@/lib/advent/calendar.server";
import styles from "./advent.module.css";

function safeHref(url: string | null): string | null {
    if (!url) return null;
    try {
        const u = new URL(url);
        return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
    } catch {
        return null;
    }
}

/** Shared by the real calendar and the editor's unsaved preview. */
export default function AdventContentCard({
    content,
    dayLabel,
    empty,
    close,
    banner,
    onClose,
}: {
    content: DoorContent | null | undefined;
    dayLabel: string;
    empty: string;
    close: string;
    banner?: ReactNode;
    onClose: () => void;
}) {
    const href = safeHref(content?.linkUrl ?? null);
    return (
        <article className={styles.card}>
            {banner}
            <div className={styles.sparkles} aria-hidden>
                {Array.from({ length: 24 }, (_, i) => (
                    <span key={i} style={{ "--i": i } as CSSProperties} />
                ))}
            </div>
            <p className={styles.cardDay}>{dayLabel}</p>
            {content?.imageUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={content.imageUrl} alt="" className={styles.cardImg} />
            )}
            <h2 className={styles.cardTitle}>{content ? content.title : empty}</h2>
            {content?.body && <p className={styles.cardBody}>{content.body}</p>}
            {href && (
                <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={styles.cardLink}
                >
                    {content?.linkLabel || href.replace(/^https?:\/\//, "")}
                </a>
            )}
            <div className={styles.cardActions}>
                <button type="button" className={styles.close} onClick={onClose}>
                    {close}
                </button>
            </div>
        </article>
    );
}
