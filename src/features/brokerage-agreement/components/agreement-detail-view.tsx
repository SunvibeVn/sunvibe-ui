"use client";

import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { Fragment, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

import { agreementAfter, type AgreementModel } from "../lib/agreement-model";
import type { EligibilityKey } from "../lib/reason-text";
import { stopErrorKey } from "../lib/stop-text";
import { type AskedCommand, stillOffered } from "../lib/unsure-model";
import { getAgreement } from "../services/agreement-api";

import { ActivationForm } from "./activation-form";
import { AdvertisingPanel } from "./advertising-panel";
import { AgreementHistorySection } from "./agreement-history-section";
import { AgreementStopSection } from "./agreement-stop-section";
import { AgreementVersionList } from "./agreement-version-list";
import { DraftEditForm } from "./draft-edit-form";
import { DraftOpenNotice } from "./draft-open-notice";
import { DraftSendDialog } from "./draft-send-dialog";
import { PaperRecordSection } from "./paper-record-section";
import { PhotoConsentSection } from "./photo-consent-section";

const LOADING: AgreementModel = { kind: "loading" };

/** An instant on the staff page, as the version list formats its times (the page's provider sets the zone). */
const TIME_FORMAT = { dateStyle: "medium", timeStyle: "short" } as const;

/**
 * The workspace page of one brokerage agreement (brokerage-agreement US-4 AC-3 part, S2-D14): its state, transaction
 * type, unit, creation time and versions with their content, and a way back to its basis lead. No owner, intake,
 * property or person (BR-17). Below the header, "Advertising" (E05-S6, US-4 AC-1, S6-D7) says whether Sunvibe may
 * advertise the unit now, when the answer holds it; then, for a manager who may decide (a hint, the server decides),
 * "Activation" (US-3 AC-1 to AC-3, S6-D1, S6-D4, S11-D6) activates the version whose signed agreement was recorded or
 * refuses it, and only refuses a version the owner confirmed online before (S11-D16), while any other reader sees until
 * when it waits. The assigned Sale edits the draft in place (E05-S3, S3-D18): "Edit the draft"
 * shows the form and the survey reference instead of the draft's content. Beside it, "Lock for signing" (E05-S4,
 * S4-D14, S11-D2) asks for a confirmation and locks the draft with the data version the page read. After the list of
 * versions, while the latest one is locked for signing, "Signed agreement" (E05-S11, US-2 AC-1, AC-3) lets the assigned
 * Sale record the signed paper or that the owner did not sign. Once the latest version did not take effect, its line in
 * the list saying why, "Open a new draft" (E05-S5, S5-D10, S6-D24) opens the next one. Every read is one opening that the
 * server logs (S2-D9): one on mount, one per "Try again", one after a save, a lock, a record of the signed agreement or of
 * "Owner did not sign", a new draft, an activation, a refusal, a stop of "Agreement state" (a suspension, its release, a
 * termination or a cancellation, E05-S8), a record of "Photo permission" (what the owner withdrew outside the website,
 * E05-S9b, US-7) or a "Reload". The control pressed is gone after such a read: the sentence that says why it was read takes
 * the focus, else the page's title, or the answer of a read that failed; "Edit the draft" takes it after Cancel (SV-313).
 * After a command whose outcome nobody knows the agreement is read once more in place (SV-523): the form that asked stays
 * with what was typed while the page still offers it, and goes otherwise, the page saying why.
 */
export function AgreementDetailView({
  agreementId,
  belowAdvertising,
}: {
  agreementId: string;
  /**
   * Placed by the page below "Advertising" once the agreement is read; every reread unmounts it (E06S1-D12), a reread in
   * place when the agreement changed.
   */
  belowAdvertising?: ReactNode;
}) {
  const t = useTranslations("BrokerageAgreement");
  const format = useFormatter();
  const [model, setModel] = useState<AgreementModel>(LOADING);
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState(false);
  /** "Show history" (E05-S7, E05S7-P10): kept across the reread that follows a command, so the section stays open. */
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirmingSend, setConfirmingSend] = useState(false);
  /** "A version is still pending. The page was reloaded.": kept across the read it causes. */
  const [stillPending, setStillPending] = useState(false);
  /**
   * "Something changed. The page was reloaded.", after an activation or a refusal met a changed state (E05S6-P14), or the
   * text the activation gave (a version without a recorded signed agreement, S11-D16): kept across the read it causes.
   */
  const [activationChanged, setActivationChanged] = useState<EligibilityKey | null>(null);
  /** The code of a refused stop (E05S8-P15): kept across the read it causes, so its sentence shows after it. */
  const [stopChanged, setStopChanged] = useState<string | null>(null);
  /** A form whose outcome nobody knows is gone after the read that followed: the page says to check it (SV-523). */
  const [unsure, setUnsure] = useState(false);
  /** Part of the key of every section that holds a form, so that a form that went does not come back open. */
  const [formsRound, setFormsRound] = useState(0);
  const versionsId = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const editRef = useRef<HTMLButtonElement>(null);
  /** The sentence that says why the page was read again (one at a time), and the answer of a read without an agreement. */
  const noticeRef = useRef<HTMLDivElement>(null);
  const failureRef = useRef<HTMLDivElement>(null);
  /** Where the focus goes once the read has answered or the form closed, when the control that had it is gone. */
  const landing = useRef<"answer" | "edit" | null>(null);
  /** Next hides the route: an answer that comes meanwhile moves no focus when the route shows again. */
  const hidden = useRef(false);
  /** Counts what makes an answer of a read in place late: another read, or a route that Next hid. */
  const reads = useRef(0);
  /** A read in place failed: the page still shows what it read before a command whose outcome nobody knows. */
  const unread = useRef(false);
  /** Counts the reads in place that brought the page: an older read that answers after one does not take it back. */
  const readsInPlace = useRef(0);
  /** Counts how often Next hid the route: a command that was sent before has no form left on the page. */
  const [visit, setVisit] = useState(0);
  const visits = useRef(0);

  useEffect(() => {
    let dropped = false;
    const before = readsInPlace.current;
    void getAgreement(agreementId).then((result) => {
      if (!dropped && before === readsInPlace.current) setModel(agreementAfter(result));
    });
    return () => {
      dropped = true;
    };
  }, [agreementId, attempt]);

  // The first read of the page moves no focus, and a person who went on elsewhere meanwhile keeps their place.
  // In the commit that shows the answer: run later, it could meet a "Try again" pressed by then and use up the landing
  // of the read that this press starts.
  useLayoutEffect(() => {
    if (model.kind === "loading" || landing.current === null) return;
    const answer = noticeRef.current ?? titleRef.current ?? failureRef.current;
    const target = landing.current === "edit" ? editRef.current : answer;
    landing.current = null;
    if (document.activeElement === null || document.activeElement === document.body) target?.focus();
  }, [model, editing]);

  // Next keeps this route hidden (Activity): nothing of the agreement stays in it, the edit form and its values
  // included, and the next read starts as the first.
  useLayoutEffect(() => {
    hidden.current = false;
    return () => {
      hidden.current = true;
      visits.current += 1;
      setVisit((count) => count + 1);
      reads.current += 1;
      unread.current = false;
      landing.current = null;
      setModel(LOADING);
      setEditing(false);
      setHistoryOpen(false);
      setConfirmingSend(false);
      setStillPending(false);
      setActivationChanged(null);
      setStopChanged(null);
      setUnsure(false);
    };
  }, []);

  const retry = () => {
    if (!hidden.current) landing.current = "answer";
    reads.current += 1;
    setModel(LOADING);
    setAttempt((count) => count + 1);
  };
  const cancelEdit = () => {
    landing.current = "edit";
    setEditing(false);
  };
  const leaveForms = () => {
    setEditing(false);
    setConfirmingSend(false);
    setStillPending(false);
    setActivationChanged(null);
    setStopChanged(null);
    setUnsure(false);
  };
  // A saved or sent draft, a new draft, an activation or a refusal, or a "Reload": leave edit mode, close the send
  // dialog and read the agreement again. A form closed while the page was unread ends here too, and the page then says it.
  const reread = () => {
    const leftUnread = unread.current;
    unread.current = false;
    leaveForms();
    retry();
    if (leftUnread) setUnsure(true);
  };
  // The new draft was refused because a version is still pending: say so and read the agreement again.
  const rereadStillPending = () => {
    reread();
    setStillPending(true);
  };
  // The activation or its refusal met a version no longer awaiting it, a changed statement, or a version without a
  // recorded signed agreement: say so (the text given, else the default) and read again.
  const rereadChanged = (key?: EligibilityKey) => {
    reread();
    setActivationChanged(key ?? "activation.changed");
  };
  // A stop was refused because the state changed (a 403 or a 409 code): read again, then say why (E05S8-P15).
  const rereadStopChanged = (code: string) => {
    reread();
    setStopChanged(code);
  };
  // Nobody knows what became of a command: read again without taking the page away, so that its form can stay. Without an
  // answer that shows the agreement the page stays as it is, and the form offers "Reload".
  const rereadFor = async (asked: AskedCommand): Promise<boolean> => {
    // The answer of the command came to a route that Next hid: it reads and keeps nothing.
    if (hidden.current) return false;
    unread.current = true;
    reads.current += 1;
    const read = reads.current;
    const after = agreementAfter(await getAgreement(agreementId));
    if (read !== reads.current || model.kind !== "ready") return false;
    if (after.kind !== "ready" && after.kind !== "not-found") {
      // The person left the page and came back while the command ran: its form is gone, so the page says it.
      if (visit !== visits.current) setUnsure(true);
      return false;
    }
    unread.current = false;
    readsInPlace.current += 1;
    if (after.kind === "not-found" || !stillOffered(model, after, asked)) {
      leaveForms();
      setFormsRound((count) => count + 1);
      setUnsure(true);
      landing.current = "answer";
    }
    setModel(after);
    return true;
  };

  const unsureAlert = unsure && <Alert tone="info">{t("unsure.unknown")}</Alert>;

  switch (model.kind) {
    case "session":
      return null;
    case "loading":
      return (
        <p role="status" className="text-sm text-slate-500">
          {t("detail.loading")}
        </p>
      );
    case "not-found":
      return (
        <div ref={failureRef} tabIndex={-1} className="space-y-3 outline-none">
          {unsureAlert}
          <Alert tone="info">
            <p>{t("detail.notFound")}</p>
          </Alert>
        </div>
      );
    case "error":
      return (
        <div className="space-y-3">
          <div ref={failureRef} tabIndex={-1} className="outline-none">
            <Alert tone="error">
              <p>{t("detail.loadFailed")}</p>
              {model.correlationId !== undefined && (
                <p className="mt-1 text-xs">{t("detail.supportCode", { correlationId: model.correlationId })}</p>
              )}
            </Alert>
          </div>
          <Button variant="secondary" onClick={retry}>
            {t("detail.retry")}
          </Button>
        </div>
      );
    case "ready": {
      const { agreement, versions, canEditDraft, canOpenDraft, draft, dataVersion, advertising, activation } = model;
      const { stop, photoConsent, paperRecord } = model;
      const draftEditor =
        editing && canEditDraft && draft !== null && dataVersion !== null
          ? {
              versionNo: draft.versionNo ?? 0,
              node: (
                <DraftEditForm
                  agreementId={agreementId}
                  dataVersion={dataVersion}
                  version={draft}
                  onSaved={reread}
                  onCancel={cancelEdit}
                  onReload={reread}
                  onUnknown={() => rereadFor("editDraft")}
                />
              ),
            }
          : undefined;
      return (
        <div className="space-y-4">
          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
            <h1 ref={titleRef} tabIndex={-1} className="text-xl font-semibold text-slate-900 focus:outline-none">
              {t("detail.title")}
            </h1>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-slate-500">{t("detail.status")}</dt>
                <dd className="font-semibold text-slate-900">{t(agreement.statusKey)}</dd>
              </div>
              <div>
                <dt className="text-slate-500">{t("detail.transactionType")}</dt>
                <dd className="text-slate-900">{t(agreement.transactionTypeKey)}</dd>
              </div>
              <div>
                <dt className="text-slate-500">{t("detail.unit")}</dt>
                <dd className="break-words text-slate-900">{agreement.unitCode ?? t("detail.noCode")}</dd>
              </div>
              {agreement.createdAt !== null && (
                <div>
                  <dt className="text-slate-500">{t("detail.createdAt")}</dt>
                  <dd className="text-slate-900">
                    {format.dateTime(new Date(agreement.createdAt), { dateStyle: "medium", timeStyle: "short" })}
                  </dd>
                </div>
              )}
            </dl>
            {agreement.leadPath !== null && (
              <Link
                href={agreement.leadPath}
                prefetch={false}
                className="inline-flex text-sm font-semibold text-violet-700 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600"
              >
                {t("detail.openLead")}
              </Link>
            )}
          </div>
          {advertising !== undefined && <AdvertisingPanel model={advertising} />}
          <Fragment key={`below-${dataVersion}`}>{belowAdvertising}</Fragment>
          {unsure && (
            <div ref={noticeRef} tabIndex={-1} className="outline-none">
              {unsureAlert}
            </div>
          )}
          {stopChanged !== null && (
            <div ref={noticeRef} tabIndex={-1} className="outline-none">
              <Alert tone="info">{t(stopErrorKey(stopChanged))}</Alert>
            </div>
          )}
          {stop !== undefined && (
            <AgreementStopSection
              key={`stop-${formsRound}`}
              agreementId={agreementId}
              dataVersion={dataVersion}
              model={stop}
              onDone={reread}
              onChanged={rereadStopChanged}
              onReload={reread}
              onUnknown={rereadFor}
            />
          )}
          {photoConsent !== undefined && (
            <PhotoConsentSection
              key={`photos-${formsRound}`}
              agreementId={agreementId}
              model={photoConsent}
              onDone={reread}
              onChanged={rereadStopChanged}
              onReload={reread}
              onUnknown={(photoWithdrawal) => rereadFor({ photoWithdrawal })}
            />
          )}
          {(activation?.kind === "decide" || activation?.kind === "refuseOnly") && dataVersion !== null && (
            <ActivationForm
              // A statement ticked and a call noted for one version, or before another change, never stand for another one.
              key={`activation-${formsRound}-${dataVersion}-${activation.versionNo}-${activation.kind === "decide" ? activation.statementVersion : ""}`}
              agreementId={agreementId}
              dataVersion={dataVersion}
              model={activation}
              onDecided={reread}
              onChanged={rereadChanged}
              onReload={reread}
              onUnknown={() => rereadFor("activation")}
            />
          )}
          <section
            aria-labelledby={versionsId}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id={versionsId} className="text-base font-semibold text-slate-900">
                {t("detail.versions")}
              </h2>
              {canEditDraft && draftEditor === undefined && (
                <div key={formsRound} className="flex flex-wrap gap-2">
                  <Button ref={editRef} variant="secondary" className="px-4 py-2" onClick={() => setEditing(true)}>
                    {t("edit.open")}
                  </Button>
                  <Button className="px-4 py-2" onClick={() => setConfirmingSend(true)}>
                    {t("send.open")}
                  </Button>
                </div>
              )}
            </div>
            {(stillPending || activationChanged !== null) && (
              <div ref={noticeRef} tabIndex={-1} className="outline-none">
                <Alert tone="info">{t(activationChanged ?? "newDraft.pending")}</Alert>
              </div>
            )}
            {activation?.kind === "waiting" && (
              <p className="text-sm text-slate-700">
                {t("activation.waiting", { time: format.dateTime(new Date(activation.activateBy), TIME_FORMAT) })}
              </p>
            )}
            {canOpenDraft && dataVersion !== null && (
              <DraftOpenNotice
                key={`open-${formsRound}`}
                agreementId={agreementId}
                dataVersion={dataVersion}
                onOpened={reread}
                onNotAllowed={rereadStillPending}
                onReload={reread}
                onUnknown={() => rereadFor("openDraft")}
              />
            )}
            <AgreementVersionList versions={versions} draftEditor={draftEditor} />
          </section>
          {paperRecord !== undefined && (
            <PaperRecordSection
              key={`paper-${formsRound}`}
              part={paperRecord.part}
              viewerIsAssignedSale={paperRecord.viewerIsAssignedSale}
              onRecorded={reread}
              onReload={reread}
              onUnknown={() => rereadFor("paperRecord")}
            />
          )}
          <AgreementHistorySection
            agreementId={agreementId}
            dataVersion={dataVersion}
            open={historyOpen}
            onToggle={() => setHistoryOpen((value) => !value)}
          />
          {confirmingSend && canEditDraft && draft !== null && dataVersion !== null && draftEditor === undefined && (
            <DraftSendDialog
              agreementId={agreementId}
              versionNo={draft.versionNo ?? 0}
              dataVersion={dataVersion}
              onClose={() => setConfirmingSend(false)}
              onSent={reread}
              onReload={reread}
              onUnknown={() => rereadFor("sendDraft")}
            />
          )}
        </div>
      );
    }
  }
}
