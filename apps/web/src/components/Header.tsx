import { Link } from "@/i18n/navigation";
import { createClient } from "@/utils/supabase/server";
import { getLocale, getTranslations } from "next-intl/server";
import { ReactElement } from "react";
import type { User } from "@supabase/supabase-js";
import { isAdminFromUser } from "@/lib/auth/isAdmin";
import { getOwnMembership } from "@/lib/media/membership.server";
import { adventToday, isRecipient } from "@/lib/advent/calendar.server";
import { ADVENT_IN_SEASON } from "@/lib/advent/constants";
import ThemeToggle from "@/components/ThemeToggle";
import UserMenu from "@/components/UserMenu";

type HeaderProps = {
    variant?: "transparent" | "solid";
    mode?: "fixed" | "sticky";
};

export default async function Header({ variant = "solid", mode = "sticky" }: HeaderProps) {
    // getLocale() works because setRequestLocale() is called in parent layouts
    const locale = await getLocale();
    const t = await getTranslations({ locale });
    const supabase = await createClient();
    const {
        data: { user },
    } = await supabase.auth.getUser();

    const isMediaMember = user ? await hasMediaAccess(user) : false;
    const isAdmin = isAdminFromUser(user);
    // While in season: her during December, admins any time. Off season admins use Admin → Julekalender.
    const showAdvent =
        ADVENT_IN_SEASON &&
        !!user &&
        (isAdmin || (isRecipient(user) && adventToday().month === 12));

    const position = mode === "fixed" ? "fixed" : "sticky";
    const base = `${position} top-0 z-50 h-16 w-full backdrop-blur-sm`;
    const look = variant === "transparent" ? "bg-black/10 text-white" : "bg-gray-900 text-white";

    return (
        <header className={`${base} ${look}`}>
            {/* On phones, center the links in the space left of the user menu */}
            <nav className="relative flex h-full w-full items-center justify-center pr-14 pl-4 sm:px-8">
                <ul className="flex gap-4 sm:gap-8">
                    <NavItems
                        isLoggedIn={!!user}
                        isAdmin={isAdmin}
                        isMediaMember={isMediaMember}
                        showAdvent={showAdvent}
                        t={t}
                    />
                </ul>

                {/* Right: theme (wide) + user menu; theme also in dropdown on narrow */}
                <div className="absolute right-4 flex items-center gap-1 sm:right-8">
                    <div className="max-sm:hidden">
                        <ThemeToggle />
                    </div>
                    <UserMenu
                        isLoggedIn={!!user}
                        logoutLabel={t("header.logout")}
                        themeLightLabel={t("header.themeLight")}
                        themeDarkLabel={t("header.themeDark")}
                    />
                </div>
            </nav>
        </header>
    );
}

/** Only members (and admins) see the Requests link. A failed lookup just hides it. */
async function hasMediaAccess(user: User): Promise<boolean> {
    try {
        return (await getOwnMembership(user))?.active ?? false;
    } catch (e) {
        console.error("header:", (e as Error).message);
        return false;
    }
}

type NavAuthProps = {
    isLoggedIn: boolean;
    isAdmin: boolean;
    isMediaMember: boolean;
    showAdvent: boolean;
    t: (key: string) => string;
};

function NavItems({
    isLoggedIn,
    isAdmin,
    isMediaMember,
    showAdvent,
    t,
}: NavAuthProps): ReactElement {
    return isLoggedIn ? (
        <AuthLinks isAdmin={isAdmin} isMediaMember={isMediaMember} showAdvent={showAdvent} t={t} />
    ) : (
        <GuestLinks t={t} />
    );
}

function AuthLinks({
    isAdmin,
    isMediaMember,
    showAdvent,
    t,
}: {
    isAdmin: boolean;
    isMediaMember: boolean;
    showAdvent: boolean;
    t: (k: string) => string;
}): ReactElement {
    return (
        <>
            <li>
                <Link href="/dashboard" className="hover:text-gray-300">
                    {t("header.home")}
                </Link>
            </li>
            <li>
                <Link href="/monster" className="hover:text-gray-300">
                    {t("monster.pageTitle")}
                </Link>
            </li>
            {isMediaMember && (
                <li>
                    <Link href="/requests" className="hover:text-gray-300">
                        {t("header.requests")}
                    </Link>
                </li>
            )}
            {showAdvent && (
                <li>
                    <Link
                        href="/advent"
                        className="hover:text-gray-300"
                        aria-label={t("header.advent")}
                    >
                        <span aria-hidden>🎄</span>
                        <span className="max-sm:hidden"> {t("header.advent")}</span>
                    </Link>
                </li>
            )}
            {isAdmin && (
                <li>
                    <Link href="/admin" className="hover:text-gray-300">
                        {t("header.admin")}
                    </Link>
                </li>
            )}
        </>
    );
}

function GuestLinks({ t }: { t: (k: string) => string }): ReactElement {
    return (
        <>
            <li>
                <Link href="/login" className="hover:text-gray-300">
                    {t("header.home")}
                </Link>
            </li>
            <li>
                <Link href="/login" className="hover:text-gray-300">
                    {t("header.login")}
                </Link>
            </li>
        </>
    );
}
