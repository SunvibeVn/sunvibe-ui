"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";

import { useChecklistMedia } from "./media-context";

type PhotoKeptNoticeProps = {
  /** Where "Upload" files the photos ("Space P101 · Kitchen"); null until a category is chosen. */
  target?: string | null;
  /** Left out where the checklist takes no photos: only Discard is offered. */
  onUpload?: () => void;
};

/**
 * The photos picked before their category (SV-194), in sight wherever the page holds some: with "Upload" beside the
 * form, with Discard alone where no form shows. Discard asks first: a camera photo may exist nowhere else.
 */
export function PhotoKeptNotice({ target = null, onUpload }: PhotoKeptNoticeProps) {
  const t = useTranslations("OwnerLeads");
  const media = useChecklistMedia();
  const count = media?.kept.length ?? 0;
  if (media === null || count === 0) return null;
  const discard = () => {
    if (window.confirm(t("checklist.media.upload.discardConfirm", { count }))) media.dropKept();
  };
  return (
    <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3">
      <p role="status" className="text-sm font-semibold text-amber-900">
        {t("checklist.media.upload.kept", { count })}
      </p>
      {onUpload !== undefined && (
        <p className="break-words text-sm text-amber-900">
          {target === null ? t("checklist.media.upload.keptNoCategory") : t("checklist.media.upload.keptTarget", { target })}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {onUpload !== undefined && <Button onClick={onUpload}>{t("checklist.media.upload.uploadKept", { count })}</Button>}
        <Button variant="ghost" onClick={discard}>
          {t("checklist.media.upload.discardKept")}
        </Button>
      </div>
    </div>
  );
}
