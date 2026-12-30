"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

import { agreementPath } from "../lib/agreement-model";
import { eligibilityAfter, type EligibilityModel, type EligibilityRow } from "../lib/eligibility-model";
import { getEligibility } from "../services/eligibility-api";

import { AgreementDraftDialog } from "./agreement-draft-dialog";

type SectionProps = {
  leadId: string;
  /** The eligibility is read again when this changes: the lead's version. */
  refreshKey: number | undefined;
};

const LOADING: EligibilityModel = { kind: "loading" };

/**
 * Whether each unit of the lead's latest completed intake can get an agreement now, and why not (brokerage-agreement
 * US-1). The first read shows a loading line; a later read keeps what is shown until its answer arrives. A lead with no
 * completed intake keeps the region with its own line; an intake that lists no unit says so. A 404, a 403, the session
 * states and an answer without `basisState` remove the section. Every state the region shows ends with brief E-1: units
 * of the old direct property form and survey parts left out of an intake are not listed (brokerage-agreement E-1,
 * S3-D19). The assigned Sale drafts an agreement on an eligible unit without one; a unit with an agreement in progress
 * says so, with a link when the agreement rests on this lead (brokerage-agreement E05-S2, S2-D14). The section itself
 * calls no router hook. After a draft whose outcome nobody knows the units are read again behind the dialog (SV-523): it
 * stays with its dates while the unit may still get a draft, and goes otherwise, the section saying why.
 */
export function EligibilitySection({ leadId, refreshKey }: SectionProps) {
  const t = useTranslations("BrokerageAgreement");
  const [model, setModel] = useState<EligibilityModel>(LOADING);
  const [attempt, setAttempt] = useState(0);
  const [draftFor, setDraftFor] = useState<EligibilityRow | null>(null);
  /** A draft whose outcome nobody knows, on a unit that can no longer get one: the section says to check it. */
  const [unsure, setUnsure] = useState(false);
  const unsureRef = useRef<HTMLDivElement>(null);
  /** Counts what makes the answer of a read behind the dialog late: another read, or a route that Next hid. */
  const reads = useRef(0);
  /** A read behind the dialog failed: the list is the one from before a draft whose outcome nobody knows. */
  const unread = useRef(false);
  /** Next hides the route: an answer that comes meanwhile reads and keeps nothing. */
  const hidden = useRef(false);
  const headingId = useId();

  useEffect(() => {
    let dropped = false;
    reads.current += 1;
    const read = reads.current;
    void getEligibility(leadId).then((result) => {
      if (!dropped && read === reads.current) setModel(eligibilityAfter(result));
    });
    return () => {
      dropped = true;
    };
  }, [leadId, refreshKey, attempt]);

  // Next keeps this route hidden (Activity): what it showed is forgotten, and the next read starts as the first one.
  useLayoutEffect(() => {
    hidden.current = false;
    return () => {
      hidden.current = true;
      reads.current += 1;
      unread.current = false;
      setModel(LOADING);
      setUnsure(false);
    };
  }, []);

  // It tells the person to check what was read again: only beside the answer of that read, never while it loads or failed.
  const unsureShown = unsure && model.kind !== "loading" && model.kind !== "error";
  // The dialog and the button that opened it are gone: the sentence that says why takes the focus.
  useEffect(() => {
    if (unsureShown) unsureRef.current?.focus();
  }, [unsureShown]);

  if (model.kind === "hidden" && !unsure) return null;

  const retry = () => {
    setModel(LOADING);
    setAttempt((count) => count + 1);
  };
  const openDraft = (row: EligibilityRow) => {
    setUnsure(false);
    setDraftFor(row);
  };
  // A refused draft: read again, keeping the list on screen until the answer arrives.
  const reread = () => setAttempt((count) => count + 1);
  // The dialog closed: over a list from before a draft whose outcome nobody knows, the section reads first and says so.
  const closeDraft = () => {
    setDraftFor(null);
    if (!unread.current) return;
    unread.current = false;
    setUnsure(true);
    retry();
  };
  // Nobody knows whether the draft was created. Answers whether the units could be read again.
  const rereadFor = async (unitId: string): Promise<boolean> => {
    if (hidden.current) return false;
    unread.current = true;
    reads.current += 1;
    const read = reads.current;
    const result = await getEligibility(leadId);
    const after = eligibilityAfter(result);
    if (read !== reads.current || after.kind === "error" || (!result.ok && result.kind !== "http")) return false;
    unread.current = false;
    if (after.kind !== "ready" || !after.rows.some((row) => row.unitId === unitId && row.canDraft)) {
      setDraftFor(null);
      setUnsure(true);
    }
    setModel(after);
    return true;
  };

  return (
    <section aria-labelledby={headingId} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <h2 id={headingId} className="text-base font-semibold text-slate-900">
        {t("eligibility.title")}
      </h2>
      {unsureShown && (
        <div ref={unsureRef} tabIndex={-1} className="outline-none">
          <Alert tone="info">{t("unsure.unknown")}</Alert>
        </div>
      )}
      {model.kind === "loading" && (
        <p role="status" className="text-sm text-slate-500">
          {t("eligibility.loading")}
        </p>
      )}
      {model.kind === "none" && <p className="text-sm text-slate-700">{t("eligibility.noBasis")}</p>}
      {model.kind === "error" && (
        <div className="space-y-3">
          <Alert tone="error">
            <p>{t("eligibility.loadFailed")}</p>
            {model.correlationId !== undefined && (
              <p className="mt-1 text-xs">{t("eligibility.supportCode", { correlationId: model.correlationId })}</p>
            )}
          </Alert>
          <Button variant="secondary" onClick={retry}>
            {t("eligibility.retry")}
          </Button>
        </div>
      )}
      {model.kind === "ready" && model.rows.length === 0 && (
        <p className="text-sm text-slate-700">{t("eligibility.noUnits")}</p>
      )}
      {model.kind === "ready" && model.rows.length > 0 && (
        <>
          <ul className="divide-y divide-slate-100">
            {model.rows.map((row, index) => (
              <li key={`${index}:${row.unitId}`} className="space-y-1 py-2 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 break-words text-sm font-semibold text-slate-900">
                    {row.unitCode ?? t("eligibility.noCode")}
                  </span>
                  {row.agreementInProgress ? (
                    <Badge tone="info">{t("eligibility.inProgress")}</Badge>
                  ) : (
                    <Badge tone={row.eligible ? "success" : "warning"}>
                      {t(row.eligible ? "eligibility.eligible" : "eligibility.notEligible")}
                    </Badge>
                  )}
                </div>
                {row.reasonKeys.map((key, reason) => (
                  <p key={`${reason}:${key}`} className="text-sm text-slate-700">
                    {t(key)}
                  </p>
                ))}
                {row.agreementInProgress && (
                  <p className="text-sm text-slate-700">
                    {t("eligibility.inProgressNote")}
                    {row.agreementId !== null && (
                      <>
                        {" "}
                        <Link
                          href={agreementPath(row.agreementId)}
                          prefetch={false}
                          className="font-semibold text-violet-700 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600"
                        >
                          {t("eligibility.openAgreement")}
                        </Link>
                      </>
                    )}
                  </p>
                )}
                {row.canDraft && (
                  <div className="pt-1">
                    <Button variant="secondary" className="px-4 py-2" onClick={() => openDraft(row)}>
                      {t("eligibility.draft")}
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {model.assignedOnly && <p className="text-sm text-slate-600">{t("eligibility.assignedOnly")}</p>}
        </>
      )}
      {model.kind !== "hidden" && <p className="text-sm text-slate-600">{t("eligibility.notListed")}</p>}
      {draftFor !== null && (
        <AgreementDraftDialog
          leadId={leadId}
          unitId={draftFor.unitId}
          unitCode={draftFor.unitCode}
          onClose={closeDraft}
          onRefused={reread}
          onUnknown={() => rereadFor(draftFor.unitId)}
        />
      )}
    </section>
  );
}
