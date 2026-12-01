"use server";

import { isAdminFromUser } from "@/lib/auth/isAdmin";
import { createClient } from "@/utils/supabase/server";
import {
    applyHerDoorAction,
    createImageUpload,
    type DoorInput,
    type HerDoorAction,
    saveDoorContent,
    type SaveDoorResult,
} from "./admin.server";
import { adventYear } from "./calendar.server";

/** Every action checks the role itself: server actions can be called directly. */
async function isAdmin(): Promise<boolean> {
    const supabase = await createClient();
    const {
        data: { user },
    } = await supabase.auth.getUser();
    return isAdminFromUser(user);
}

export async function saveAdventDoor(
    day: number,
    input: DoorInput,
    expectedVersion: string
): Promise<SaveDoorResult | { ok: false; errors: null }> {
    if (!(await isAdmin())) return { ok: false, errors: null };
    return saveDoorContent(adventYear(), day, input, expectedVersion);
}

export async function prepareAdventImageUpload(
    day: number,
    contentType: string
): Promise<{ path: string; token: string } | null> {
    if (!(await isAdmin())) return null;
    return createImageUpload(adventYear(), day, contentType);
}

const HER_ACTIONS: HerDoorAction[] = ["open", "close", "resetTries", "relock"];

/** Changes what she sees. The admin page asks for confirmation first. */
export async function changeHerAdventDoor(
    day: number,
    action: HerDoorAction
): Promise<{ ok: boolean }> {
    if (!(await isAdmin()) || !HER_ACTIONS.includes(action)) return { ok: false };
    await applyHerDoorAction(adventYear(), day, action);
    return { ok: true };
}
