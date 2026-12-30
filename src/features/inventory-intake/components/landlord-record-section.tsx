"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { formatDate, formatDateTime } from "@/lib/format/vietnam-time";
import { usePageHide } from "@/lib/use-page-hide";

import { commandFailure, type IntakeMessage as Message } from "../lib/intake-command";
import { paperState } from "../lib/intake-steps";
import { DOCUMENT_TYPE_LABEL } from "../lib/paper-owner-text";
import { getLandlord } from "../services/landlord-api";
import type { IntakeLandlord, PaperOwnerState } from "../types";

import { useIntake } from "./intake-context";
import { IntakeMessage } from "./intake-message";
import { Fact } from "./step-card";

type Shown = { of: string; landlord: IntakeLandlord };

/** States of the current evidence that is not accepted: a manager then reads the values of another one (7.2). */
const NOT_ACCEPTED: ReadonlySet<PaperOwnerState> = new Set(["NONE", "REFUSED", "CHECK_REQUIRED"]);
/** States of evidence that ended, before its acceptance or after: they do not tell whether these are its values. */
const MAY_BE_ANOTHER: ReadonlySet<PaperOwnerState> = new Set(["WITHDRAWN", "CASE_ANSWERED"]);

/**
 * What this lead recorded of its landlord, by a press alone: the server logs each look (spec 7.2, P7-D5). It belongs to one
 * version and state of the block and lives in memory; an answer that comes after the page was left is dropped.
 */
export function LandlordRecordSection() {
  const t = useTranslations("InventoryIntake");
  const { leadId, block, leave } = useIntake();
  // A stop or a change of the contact moves the state, and no version of the intake.
  const now = `${block.version}:${paperState(block)}`;
  const [shown, setShown] = useState<Shown | null>(null);
  // Gone for good: the same state again may stand for a changed record.
  if (shown !== null && shown.of !== now) setShown(null);
  const [problem, setProblem] = useState<Message | null>(null);
  const [reading, setReading] = useState(false);
  const hintId = useId();
  /** Number of the newest look; an older answer is dropped. */
  const newest = useRef(0);

  const forget = useCallback(() => {
    newest.current += 1;
    setShown(null);
    setProblem(null);
    setReading(false);
  }, []);
  usePageHide(forget);
  // Next keeps a route hidden (Activity) after navigating away: a name or a phone must not come back with Back.
  useLayoutEffect(() => forget, [forget]);

  const look = async () => {
    const mine = ++newest.current;
    setReading(true);
    setProblem(null);
    const result = await getLandlord(leadId);
    if (mine !== newest.current) return;
    setReading(false);
    if (result.ok) {
      setShown({ of: now, landlord: result.data });
      return;
    }
    const failure = commandFailure(result);
    if (failure.kind === "leave") leave();
    else if (failure.kind === "message") setProblem(failure.message);
  };

  const landlord = shown !== null && shown.of === now ? shown.landlord : null;
  const detailsRef = useRef<HTMLDivElement>(null);
  // The button that was pressed is gone: what it showed takes the focus and is read out.
  useEffect(() => {
    if (landlord !== null) detailsRef.current?.focus();
  }, [landlord]);

  if (landlord === null) {
    return (
      <div className="space-y-2">
        {problem !== null && <IntakeMessage value={problem} />}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Button variant="secondary" pending={reading} aria-describedby={hintId} onClick={() => void look()}>
            {t("landlord.record.show")}
          </Button>
          <p id={hintId} className="text-xs text-slate-500">
            {t("landlord.record.logged")}
          </p>
          {reading && (
            <span role="status" className="sr-only">
              {t("landlord.record.loading")}
            </span>
          )}
        </div>
      </div>
    );
  }

  const { fullName, phone, documentType, documentDate, fileReference, managed } = landlord;
  const empty = !fullName && !phone && !managed;
  const state = landlord.state ?? "NONE";
  return (
    <div ref={detailsRef} tabIndex={-1} className="space-y-2 focus:outline-none">
      {managed && (
        <div className="text-sm text-slate-700">
          <p className="font-medium">{t("landlord.record.managed")}</p>
          {NOT_ACCEPTED.has(state) && <p>{t(state === "NONE" ? "landlord.record.doesNotCount" : "landlord.record.otherEvidence")}</p>}
          {MAY_BE_ANOTHER.has(state) && <p>{t("landlord.record.maybeOther")}</p>}
        </div>
      )}
      {empty ? (
        <p className="text-sm text-slate-700">{t("landlord.record.empty")}</p>
      ) : (
        <dl className="grid gap-3 sm:grid-cols-3">
          {fullName && <Fact label={t("landlord.record.name")}>{fullName}</Fact>}
          {phone && <Fact label={t("landlord.record.phone")}>{phone}</Fact>}
          {documentType && <Fact label={t("landlord.record.document")}>{t(DOCUMENT_TYPE_LABEL[documentType])}</Fact>}
          {documentDate && <Fact label={t("landlord.record.documentDate")}>{formatDate(documentDate)}</Fact>}
          {fileReference && <Fact label={t("landlord.record.fileReference")}>{fileReference}</Fact>}
          {managed?.recordState && <Fact label={t("landlord.record.recordState")}>{t(`landlord.record.${managed.recordState}`)}</Fact>}
          {managed?.recheckSince && <Fact label={t("landlord.record.recheckSince")}>{formatDateTime(managed.recheckSince)}</Fact>}
          {managed?.pendingName && <Fact label={t("landlord.record.pendingName")}>{managed.pendingName}</Fact>}
          {managed?.pendingPhone && <Fact label={t("landlord.record.pendingPhone")}>{managed.pendingPhone}</Fact>}
        </dl>
      )}
    </div>
  );
}
