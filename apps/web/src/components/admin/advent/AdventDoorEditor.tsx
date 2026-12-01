"use client";

import {
    useEffect,
    useId,
    useRef,
    useState,
    useTransition,
    type FormEvent,
    type ReactElement,
} from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Eye, EyeOff, FlaskConical, ImagePlus, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ErrorText, FieldRow, FieldText, Help, Label } from "@/components/ui/Fields";
import { createClient } from "@/utils/supabase/client";
import type { AdminDoor, DoorField, DoorFieldError, DoorInput } from "@/lib/advent/admin.server";
import { prepareAdventImageUpload, saveAdventDoor } from "@/lib/advent/admin.actions";
import AdventDraftPreview from "./AdventDraftPreview";
import { isoToOsloLocal, osloLocalToIso } from "@/lib/advent/dates";

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp,image/gif";

const inputClass =
    "border-border bg-surface text-foreground placeholder-muted w-full rounded-xl border px-3 py-2 outline-none focus:border-border-subtle focus:ring-primary/20 focus:ring-2";

function initialInput(door: AdminDoor): DoorInput {
    return {
        title: door.title,
        body: door.body,
        linkUrl: door.linkUrl ?? "",
        linkLabel: door.linkLabel ?? "",
        unlockAt: door.unlockAt ? isoToOsloLocal(door.unlockAt) : "",
        passcode: door.passcode ?? "",
        imagePath: door.imagePath,
    };
}

/** Edit content and lock settings without recording an opening or a passcode attempt. */
export default function AdventDoorEditor({ door }: { door: AdminDoor }): ReactElement {
    const t = useTranslations("admin.advent.editor");
    const router = useRouter();
    const ids = useId();
    const fileRef = useRef<HTMLInputElement>(null);

    const [saved, setSaved] = useState(() => initialInput(door));
    const [input, setInput] = useState(saved);
    const [version, setVersion] = useState(door.version);
    const [conflict, setConflict] = useState(false);
    const [preview, setPreview] = useState(door.imageUrl);
    const [testing, setTesting] = useState(false);
    const [showPasscode, setShowPasscode] = useState(false);
    const [errors, setErrors] = useState<Partial<Record<DoorField, DoorFieldError>>>({});
    const [uploading, setUploading] = useState(false);
    const [pending, startTransition] = useTransition();

    useEffect(
        () => () => {
            if (preview?.startsWith("blob:")) URL.revokeObjectURL(preview);
        },
        [preview]
    );

    const dirty = (Object.keys(saved) as (keyof DoorInput)[]).some((k) => saved[k] !== input[k]);
    const set = (field: keyof DoorInput) => (value: string | null) => {
        setInput((i) => ({ ...i, [field]: value }));
        setErrors({});
    };
    const fieldError = (field: DoorField) =>
        errors[field] ? t(`errors.${errors[field]}`) : undefined;

    const upload = async (file: File) => {
        if (file.size > MAX_IMAGE_BYTES) return toast.error(t("imageTooBig"));
        setUploading(true);
        try {
            const target = await prepareAdventImageUpload(door.day, file.type);
            if (!target) return toast.error(t("imageWrongType"));
            const { error } = await createClient()
                .storage.from("advent")
                .uploadToSignedUrl(target.path, target.token, file, { contentType: file.type });
            if (error) throw error;
            set("imagePath")(target.path);
            setPreview(URL.createObjectURL(file));
        } catch {
            toast.error(t("imageFailed"));
        } finally {
            setUploading(false);
            if (fileRef.current) fileRef.current.value = "";
        }
    };

    const submit = (e: FormEvent) => {
        e.preventDefault();
        startTransition(async () => {
            try {
                const result = await saveAdventDoor(door.day, input, version);
                if (result.ok) {
                    setVersion(result.version);
                    setSaved({ ...input, imagePath: result.imagePath });
                    setInput((latest) =>
                        latest.imagePath === input.imagePath
                            ? { ...latest, imagePath: result.imagePath }
                            : latest
                    );
                    setConflict(false);
                    toast.success(t("saved"));
                    router.refresh();
                } else if ("conflict" in result && result.conflict) {
                    setConflict(true);
                } else if (result.errors) {
                    setErrors(result.errors);
                } else {
                    toast.error(t("saveFailed"));
                }
            } catch {
                toast.error(t("saveFailed"));
            }
        });
    };

    return (
        <>
            <form
                onSubmit={submit}
                className="border-border bg-surface space-y-5 rounded-2xl border p-6"
                aria-busy={pending || uploading}
            >
                <h2 className="font-semibold">{t("heading")}</h2>
                {conflict && (
                    <div
                        role="alert"
                        className="space-y-2 rounded-lg bg-amber-500/15 p-3 text-sm text-amber-800 dark:text-amber-200"
                    >
                        <p>{t("conflict")}</p>
                        <Button type="button" onClick={() => window.location.reload()}>
                            {t("reload")}
                        </Button>
                    </div>
                )}

                {door.herState === "open" && (
                    <p className="flex items-start gap-2 rounded-lg bg-amber-500/15 p-3 text-sm text-amber-800 dark:text-amber-200">
                        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                        {t("liveWarning")}
                    </p>
                )}

                <FieldText
                    label={t("title")}
                    value={input.title}
                    onChange={(e) => set("title")(e.target.value)}
                    error={fieldError("title")}
                    maxLength={200}
                />

                <FieldRow>
                    <Label htmlFor={`${ids}-body`}>{t("body")}</Label>
                    <textarea
                        id={`${ids}-body`}
                        value={input.body}
                        onChange={(e) => set("body")(e.target.value)}
                        rows={6}
                        maxLength={10000}
                        className={inputClass}
                        aria-invalid={errors.body ? true : undefined}
                    />
                    <ErrorText>{fieldError("body")}</ErrorText>
                </FieldRow>

                <FieldRow>
                    <Label>{t("image")}</Label>
                    {preview && input.imagePath ? (
                        <div className="relative inline-block">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                                src={preview}
                                alt=""
                                className="border-border max-h-48 rounded-lg border object-cover"
                            />
                            <button
                                type="button"
                                onClick={() => set("imagePath")(null)}
                                aria-label={t("removeImage")}
                                className="absolute top-1 right-1 rounded-full bg-black/60 p-1 text-white hover:bg-black/80"
                            >
                                <X className="h-3.5 w-3.5" aria-hidden />
                            </button>
                        </div>
                    ) : input.imagePath ? (
                        <p className="text-muted text-sm">{input.imagePath}</p>
                    ) : null}
                    <div>
                        <input
                            ref={fileRef}
                            type="file"
                            accept={IMAGE_ACCEPT}
                            className="sr-only"
                            id={`${ids}-file`}
                            onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) void upload(file);
                            }}
                        />
                        <Button
                            type="button"
                            disabled={uploading || pending}
                            onClick={() => fileRef.current?.click()}
                        >
                            <ImagePlus className="h-3.5 w-3.5" aria-hidden />
                            {uploading
                                ? t("uploading")
                                : input.imagePath
                                  ? t("replaceImage")
                                  : t("uploadImage")}
                        </Button>
                    </div>
                    <ErrorText>{fieldError("image")}</ErrorText>
                </FieldRow>

                <div className="grid gap-4 sm:grid-cols-2">
                    <FieldText
                        label={t("linkLabel")}
                        value={input.linkLabel}
                        onChange={(e) => set("linkLabel")(e.target.value)}
                        error={fieldError("linkLabel")}
                        placeholder={t("linkLabelPlaceholder")}
                        maxLength={80}
                    />
                    <FieldText
                        label={t("linkUrl")}
                        type="url"
                        maxLength={2000}
                        value={input.linkUrl}
                        onChange={(e) => set("linkUrl")(e.target.value)}
                        error={fieldError("linkUrl")}
                        placeholder="https://"
                    />
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                    <FieldText
                        label={t("unlockAt")}
                        type="datetime-local"
                        value={input.unlockAt}
                        onChange={(e) => set("unlockAt")(e.target.value)}
                        error={fieldError("unlockAt")}
                        help={t("unlockAtHelp")}
                    />
                    <FieldRow>
                        <Label htmlFor={`${ids}-passcode`}>{t("passcode")}</Label>
                        <div className="relative">
                            <input
                                id={`${ids}-passcode`}
                                type={showPasscode ? "text" : "password"}
                                value={input.passcode}
                                onChange={(e) => set("passcode")(e.target.value)}
                                autoComplete="off"
                                maxLength={200}
                                className={`${inputClass} pr-10`}
                                aria-invalid={errors.passcode ? true : undefined}
                            />
                            <button
                                type="button"
                                onClick={() => setShowPasscode((s) => !s)}
                                aria-label={showPasscode ? t("hidePasscode") : t("showPasscode")}
                                className="text-muted hover:text-foreground absolute inset-y-0 right-0 px-3"
                            >
                                {showPasscode ? (
                                    <EyeOff className="h-4 w-4" aria-hidden />
                                ) : (
                                    <Eye className="h-4 w-4" aria-hidden />
                                )}
                            </button>
                        </div>
                        <ErrorText>{fieldError("passcode")}</ErrorText>
                        <Help>{t("passcodeHelp")}</Help>
                    </FieldRow>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2">
                    <Button
                        type="submit"
                        variant="primary"
                        disabled={pending || uploading || !dirty || conflict}
                    >
                        {pending ? t("saving") : t("save")}
                    </Button>
                    <Button
                        type="button"
                        disabled={pending || uploading}
                        onClick={(event) => {
                            if (!event.currentTarget.form?.reportValidity()) return;
                            if (input.unlockAt && !osloLocalToIso(input.unlockAt)) {
                                setErrors({ unlockAt: "invalidTime" });
                                return;
                            }
                            setTesting(true);
                        }}
                    >
                        <FlaskConical className="h-3.5 w-3.5" aria-hidden />
                        {t("test")}
                    </Button>
                    {dirty && <span className="text-muted text-xs">{t("unsaved")}</span>}
                </div>
            </form>
            {testing && (
                <AdventDraftPreview
                    day={door.day}
                    input={input}
                    imageUrl={preview}
                    onClose={() => setTesting(false)}
                />
            )}
        </>
    );
}
