"use client";

import { useTranslations } from "next-intl";
import { useEffect, useReducer, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { isClosedLeadStatus } from "@/features/lead-shared";
import { readFormDraft, useDraft, writeFormDraft } from "@/features/lead-shared/client";

import {
  bookingBlockKey,
  dialogAppointment,
  earlierAppointments,
  passedNoteKey,
  type Place,
  resumesToQualified,
  scheduledAppointment,
} from "../../lib/survey/appointment-view";
import { UNTICKED } from "../../lib/survey/booking-form";
import { REQUALIFY_DEFAULTS, type RequalifyTarget, requalifyTarget } from "../../lib/survey/requalify-form";
import type { SurveyCommandResult, SurveyOverlap } from "../../types";

import { type AppointmentAction, AppointmentCard } from "./appointment-card";
import { AppointmentHistory } from "./appointment-history";
import { ChecklistAction } from "./checklist-action";
import { BookDialog } from "./book-dialog";
import { CancelDialog } from "./cancel-dialog";
import { ChangeDialog } from "./change-dialog";
import { ConfirmationDialog } from "./confirmation-dialog";
import { OverlapList } from "./overlap-list";
import { RequalifyDialog } from "./requalify-dialog";
import { RequirementChanges } from "./requirement-changes";
import { ResumeDialog } from "./resume-dialog";
import { RevisionAction } from "./revision-action";
import { useSurveyPanel } from "./survey-panel-context";
import { VisitDialog } from "./visit-dialog";

/** The open dialog; an appointment's dialog names the appointment it was opened for. */
type OpenDialog = { dialog: "book" | "resume" | "requalify" } | { dialog: AppointmentAction; appointmentId: string } | null;

const NO_ITEMS: readonly never[] = [];

/** Whether the text of a requalification still has a revision to go to: only the one it was written about takes it. */
function draftHasTarget(draft: string, target: RequalifyTarget | null): boolean {
  if (target === null) return false;
  const form = readFormDraft(draft, REQUALIFY_DEFAULTS, target.checklistId);
  return writeFormDraft(form, REQUALIFY_DEFAULTS) !== "";
}

/**
 * The Survey section of the lead detail (spec 6.1, A-20), between the 2x2 grid and History, anchor `#survey`: the top
 * action (book, re-survey or the reason booking is blocked; resume; the checklist action of the current visit; requalify), the scheduled appointment with its buttons, the
 * earlier appointments collapsed and the requirement changes. Loading, empty and error states. Every button waits
 * while any command of the page runs (CR-2).
 */
export function SurveySection() {
  const t = useTranslations("OwnerLeads");
  const { userId, leadId, lead, survey, reloadSurvey, olderChanges, loadOlderChanges, busy } = useSurveyPanel();
  const [open, setOpen] = useState<OpenDialog>(null);
  /** The last save: "Saved." and the overlaps of its answer (A-10), until the next action. */
  const [saved, setSaved] = useState<{ overlaps: NonNullable<SurveyOverlap>[] } | null>(null);
  /** "Owner confirmed" of the open booking: off whenever the person opens the dialog, kept while a read redraws it. */
  const tick = useState(UNTICKED);
  const titleRef = useRef<HTMLHeadingElement>(null);
  /** Counts the dialogs that closed with their opener gone (a requalification refused after a reload). */
  const [titleAsked, askTitleFocus] = useReducer((count: number) => count + 1, 0);

  const leadPlace: Place = {
    addressText: lead.addressDetail ?? "",
    wardCode: lead.wardCode ?? "",
    latitude: typeof lead.latitude === "number" && typeof lead.longitude === "number" ? lead.latitude : null,
    longitude: typeof lead.latitude === "number" && typeof lead.longitude === "number" ? lead.longitude : null,
  };

  const close = () => setOpen(null);
  const done = (result?: SurveyCommandResult) => {
    setOpen(null);
    const overlaps = (result?.overlaps ?? []).filter((item): item is NonNullable<SurveyOverlap> => item !== null);
    setSaved({ overlaps });
  };
  // An appointment's dialog whose appointment was cancelled, visited or replaced meanwhile (seen after a reload).
  const opened = open !== null && "appointmentId" in open ? open : null;
  const gone =
    opened !== null && survey.state === "ready" && dialogAppointment(survey.block, opened.appointmentId) === null;
  // After a save, or when such a dialog closes itself, the dialog gives focus back to its opener; when that button is
  // gone (booked, cancelled, visited), focus lands on the section title instead of the page body. Runs after the
  // dialog's own cleanup.
  useEffect(() => {
    const landed = saved !== null || gone || titleAsked > 0;
    if (landed && (document.activeElement === null || document.activeElement === document.body)) {
      titleRef.current?.focus();
    }
  }, [saved, gone, titleAsked]);
  const start = (next: Exclude<OpenDialog, null>) => {
    setSaved(null);
    tick[1](UNTICKED);
    setOpen(next);
  };
  const requalify = survey.state === "ready" ? requalifyTarget(survey.block) : null;

  // A lost answer leaves the text of the dialog behind, as nobody knows whether the mark stands. The next read says so:
  // text for a revision that takes no mark any more goes (SV-158), except from an open dialog, which keeps it to copy.
  const [requalifyDraft, , clearRequalifyDraft] = useDraft({ userId, leadId, form: "surveyRequalify" });
  const left =
    survey.state === "ready" && open?.dialog !== "requalify" && requalifyDraft !== "" && !draftHasTarget(requalifyDraft, requalify);
  useEffect(() => {
    if (left) clearRequalifyDraft();
  }, [left, clearRequalifyDraft]);

  let body;
  if (survey.state === "loading") {
    body = (
      <div role="status" aria-busy="true" className="space-y-2">
        <span className="sr-only">{t("survey.loading")}</span>
        <div aria-hidden className="h-24 animate-pulse rounded-xl bg-slate-100" />
      </div>
    );
  } else if (survey.state === "error") {
    body = (
      <div className="space-y-3">
        <Alert tone="error">
          <p>{t("survey.loadFailed")}</p>
          {survey.error.correlationId !== undefined && (
            <p className="mt-1 text-xs">{t("errors.supportCode", { correlationId: survey.error.correlationId })}</p>
          )}
        </Alert>
        <Button variant="secondary" onClick={() => void reloadSurvey()}>
          {t("errors.retry")}
        </Button>
      </div>
    );
  } else {
    const block = survey.block;
    const scheduled = scheduledAppointment(block);
    const earlier = earlierAppointments(block);
    const blockedBy = bookingBlockKey(block);
    const kind = block.booking?.kind ?? "FIRST";
    const changes = lead.intentChanges ?? NO_ITEMS;
    const followsVisitNo =
      scheduled?.previousVisitId == null
        ? undefined
        : (earlier.find((entry) => entry.id === scheduled.previousVisitId)?.appointmentNo ?? undefined);
    // An appointment's dialog stays open only on the appointment it was opened for: after a conflict reload that shows
    // it cancelled, visited or replaced, the dialog closes with a note instead of sending to another appointment.
    const target = opened === null ? null : dialogAppointment(block, opened.appointmentId);
    // A closed lead offers nothing; ALREADY_SCHEDULED is shown by the appointment itself.
    const showBlocked = blockedBy !== null && blockedBy !== "ALREADY_SCHEDULED" && !isClosedLeadStatus(lead.status);
    const toQualified = resumesToQualified(block);
    const passedNote = passedNoteKey(block);

    body = (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          {blockedBy === null && (
            <Button disabled={busy} onClick={() => start({ dialog: "book" })}>
              {kind === "RESURVEY" ? t("survey.bookResurvey") : t("survey.book")}
            </Button>
          )}
          {block.resumeAllowed === true && (
            <Button variant="secondary" disabled={busy} onClick={() => start({ dialog: "resume" })}>
              {t(toQualified ? "survey.resumeQualified" : "survey.resume")}
            </Button>
          )}
          {showBlocked && <p className="text-sm text-slate-600">{t(`survey.blocked.${blockedBy}`)}</p>}
          <ChecklistAction block={block} />
          <RevisionAction block={block} />
          {requalify !== null && (
            <Button variant="secondary" disabled={busy} onClick={() => start({ dialog: "requalify" })}>
              {t("survey.requalify")}
            </Button>
          )}
        </div>

        {passedNote !== null && <Alert>{t(passedNote)}</Alert>}
        {gone && <Alert>{t("survey.appointmentChanged")}</Alert>}
        {saved !== null && (
          <div className="space-y-2">
            <Alert tone="success">{t("survey.saved")}</Alert>
            <OverlapList overlaps={saved.overlaps} />
          </div>
        )}

        {scheduled !== undefined && (
          <AppointmentCard
            appointment={scheduled}
            followsVisitNo={followsVisitNo}
            busy={busy}
            onAction={(dialog) => start({ dialog, appointmentId: scheduled.id ?? "" })}
          />
        )}
        {scheduled === undefined && earlier.length === 0 && (
          <p className="text-sm text-slate-600">{t("survey.empty")}</p>
        )}
        <AppointmentHistory appointments={earlier} resumptions={block.resumptions ?? NO_ITEMS} />
        <RequirementChanges changes={changes} total={lead.intentChangesTotal} older={olderChanges} onOlder={loadOlderChanges} />

        {open?.dialog === "book" && <BookDialog kind={kind} leadPlace={leadPlace} tick={tick} onClose={close} onSaved={done} />}
        {open?.dialog === "resume" && <ResumeDialog toQualified={toQualified} onClose={close} onSaved={() => done()} />}
        {target !== null && opened?.dialog === "edit" && (
          <ChangeDialog appointment={target} onClose={close} onSaved={() => done()} />
        )}
        {target !== null && (opened?.dialog === "confirm" || opened?.dialog === "unconfirm") && (
          <ConfirmationDialog
            appointment={target}
            confirm={opened.dialog === "confirm"}
            onClose={close}
            onSaved={() => done()}
          />
        )}
        {target !== null && opened?.dialog === "cancel" && (
          <CancelDialog appointment={target} onClose={close} onSaved={() => done()} />
        )}
        {target !== null && opened?.dialog === "visit" && (
          <VisitDialog appointment={target} onClose={close} onSaved={() => done()} />
        )}
      </div>
    );
  }

  return (
    <section
      id="survey"
      aria-labelledby="survey-title"
      className="scroll-mt-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
    >
      <h2
        id="survey-title"
        ref={titleRef}
        tabIndex={-1}
        className="text-base font-semibold text-slate-900 focus:outline-none"
      >
        {t("survey.title")}
      </h2>
      <div className="mt-3">{body}</div>
      {/* Outside the body: a lost answer reloads, and a failed read must not take the form and its message away (U-1). */}
      {open?.dialog === "requalify" && (
        <RequalifyDialog
          target={requalify}
          read={survey.state === "ready"}
          held={lead.status === "ON_HOLD"}
          onClose={() => {
            close();
            if (requalify === null) askTitleFocus();
          }}
          onSaved={() => done()}
        />
      )}
    </section>
  );
}
