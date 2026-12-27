import type { ApiResult } from "@/features/auth/client";

import type {
  ActivationRefusalType,
  BrokerageAgreementDetail,
  BrokerageAgreementVersion,
  BrokerageAgreementVersionActivation,
} from "../types";

import { type ActivationModel, activationModel } from "./activation-model";
import { type AdvertisingModel, advertisingModel } from "./advertising-model";
import { calendarDateText } from "./date-text";
import { type FeePolicyView, feePolicyModel } from "./fee-policy-model";
import { type PaperRecordLines, type PaperRecordPart, paperRecordLines, paperRecordPart } from "./paper-record-model";
import { type PhotoConsentModel, photoConsentModel } from "./photo-consent-model";
import type { EligibilityKey } from "./reason-text";
import { agreementStatusText, endedWithAgreement, transactionTypeText, versionBadgeText } from "./status-text";
import { type StopModel, stopModel } from "./stop-model";
import { type Phrase, type VersionContent, versionContent } from "./version-terms-model";

/**
 * The header of the agreement page. `unitCode` is null when the unit had no code at creation; `createdAt` (UTC) and
 * `leadPath` are null only when the answer left them out.
 */
export type AgreementHeader = {
  statusKey: EligibilityKey;
  transactionTypeKey: EligibilityKey;
  unitCode: string | null;
  createdAt: string | null;
  leadPath: string | null;
};

/**
 * What became of a version locked for signing, as the staff page shows it (brokerage-agreement E05-S5, S5-D13; E05-S11,
 * S11-D1, S11-D13): until when its signed agreement may be recorded, when staff recorded it signed or not signed (with
 * the private reason, BR-17: staff who may read the agreement see it), or by when nothing was recorded; for an old-path
 * version, when the owner confirmed or declined it online; or, for a version awaiting activation that no manager
 * activated in 14 days, by when it was not activated (E05-S6, S6-D5). `time` is an instant in UTC.
 */
export type VersionAnswer = {
  kind: "awaiting" | "recorded" | "notSigned" | "confirmed" | "rejected" | "lapsed" | "notActivated";
  time: string;
  reasonOrNull: string | null;
};

/**
 * A manager's activation decision on a version as the staff page shows it (brokerage-agreement E05-S6, S6-D3, S6-D4,
 * S6-D21). `first` (activated, with its start date, or in effect) and `refusal` (with the reason's text) hold every
 * value of their text but the time, which the list adds from `decidedAt` (an instant in UTC); both are null when the
 * answer holds no `decidedAt`, so no line has an empty time. `document` names the signed document's four values of an
 * old record; `calledAt` (E05-S11, S11-D6) the instant the manager called the owner, set only when the record holds it,
 * so an old record's lines read as before; `note` the refusal's note when it is not blank. Private values (BR-17):
 * shown only on the staff page, as text.
 */
export type VersionActivationLines = {
  decidedAt: string | null;
  first: Phrase | null;
  document: Phrase | null;
  calledAt?: string;
  refusal: Phrase | null;
  note: string | null;
};

/**
 * One version of the agreement, its dates as calendar dates, its content (brokerage-agreement E05-S3), its fee policy,
 * when it was locked for signing (E05-S4, S11-D2: an instant in UTC, null for a version never locked) and its answer
 * line (E05-S5, E05-S11: null for a version without one). `activation` (E05-S6) is set only when the answer holds the version's
 * activation decision; `paperRecord` (E05-S11, S11-D12) only when it holds a SIGNED record, in every later state, since
 * the record stays with the version.
 */
export type VersionRow = {
  versionNo: number;
  statusKey: EligibilityKey;
  startText: string;
  endText: string;
  content: VersionContent;
  fee: FeePolicyView;
  sentAt: string | null;
  answer: VersionAnswer | null;
  activation?: VersionActivationLines;
  paperRecord?: PaperRecordLines;
};

/** What a read of the agreement leaves on screen. */
export type AgreementModel =
  | { kind: "loading" }
  /** Signed out or unavailable: the session screens answer, the page shows nothing. */
  | { kind: "session" }
  /** Unknown, malformed, not visible (404) or a role that may not read it (403): one text for all. */
  | { kind: "not-found" }
  | { kind: "error"; correlationId?: string }
  | {
      kind: "ready";
      agreement: AgreementHeader;
      versions: VersionRow[];
      /** The data version a save sends back (brokerage-agreement BR-5, S3-D4); null when the answer left it out. */
      dataVersion: number | null;
      /**
       * "Edit the draft": the viewer is the assigned Sale, the agreement is drafting, the answer has a data version and a
       * DRAFT version (brokerage-agreement BR-16, S3-D2). A hint only: the server decides.
       */
      canEditDraft: boolean;
      /**
       * "Open a new draft": the viewer is the assigned Sale, the agreement is drafting, the answer has a data version and
       * no pending version (none DRAFT, AWAITING_OWNER, OWNER_CONFIRMED or ACTIVATED): the latest version did not take
       * effect, and its line in the list says why (brokerage-agreement BR-5, S5-D10, S6-D24). A hint only: the server
       * decides.
       */
      canOpenDraft: boolean;
      /** The DRAFT version as the answer holds it, the edit form's first values (E05S3-P7); null unless `canEditDraft`. */
      draft: BrokerageAgreementVersion | null;
      /** Whether Sunvibe may advertise the unit now (E05-S6, S6-D7); set only when the answer holds `advertising`. */
      advertising?: AdvertisingModel;
      /** The activation section or the waiting line (E05-S6, S6-D8, S6-D22); set only when there is one to show. */
      activation?: ActivationModel;
      /**
       * The stop section (E05-S8, spec section 6, S8-D11): set only when the answer holds an action for the viewer, an
       * end or a suspension record.
       */
      stop?: StopModel;
      /**
       * "Photo permission" (US-7, spec section 6): set only when the answer holds a recorded withdrawal or the viewer may
       * record one.
       */
      photoConsent?: PhotoConsentModel;
      /**
       * The signed agreement's region (E05-S11, US-2 AC-1, BR-16): set only while the latest version awaits its record
       * and the answer holds the recording statement; the region shows for the assigned Sale only (a hint, the server
       * decides).
       */
      paperRecord?: { part: PaperRecordPart; viewerIsAssignedSale: boolean };
    };

/** The workspace page of one agreement. */
export function agreementPath(agreementId: string): string {
  return `/workspace/brokerage-agreements/${agreementId}`;
}

const NOT_FOUND_STATUSES = new Set([403, 404]);

/** The pending draft of the answer: its DRAFT version, the latest one if it held more. */
function draftOf(versions: BrokerageAgreementVersion[]): BrokerageAgreementVersion | null {
  const drafts = versions.filter((version) => version.status === "DRAFT");
  return drafts.reduce<BrokerageAgreementVersion | null>(
    (latest, version) => (latest === null || (version.versionNo ?? 0) > (latest.versionNo ?? 0) ? version : latest),
    null,
  );
}

/** The versions that keep a new draft from being opened: one still pending, or one in effect (BR-5, S5-D10). */
const PENDING_STATUSES: ReadonlySet<string> = new Set(["DRAFT", "AWAITING_OWNER", "OWNER_CONFIRMED", "ACTIVATED"]);

const present = (value: string | null | undefined): value is string => typeof value === "string" && value !== "";

/**
 * The answer line of a version, from the effective state the detail answers (brokerage-agreement S5-D8, S5-D13,
 * S11-D1, S11-D13): the record's deadline while it awaits its signed agreement or once lapsed; the record's time once
 * staff recorded it signed or not signed (with the reason); for an old-path version, the time of the owner's online
 * answer; none for any other state or when that time is absent. A lapsed version with `activateBy` is one awaiting
 * activation that no manager activated in 14 days (S6-D5, S6-D19): its line names that deadline; one without it keeps
 * the 7-day deadline. No time is compared with the browser's clock (S5-D19 (5)).
 */
function answerOf(version: BrokerageAgreementVersion): VersionAnswer | null {
  const { status, answerBy, ownerAnsweredAt, activateBy, paperRecord } = version;
  const recordedAt = paperRecord?.recordedAt;
  if (status === "AWAITING_OWNER" && present(answerBy)) return { kind: "awaiting", time: answerBy, reasonOrNull: null };
  if (status === "LAPSED" && present(activateBy)) return { kind: "notActivated", time: activateBy, reasonOrNull: null };
  if (status === "LAPSED" && present(answerBy)) return { kind: "lapsed", time: answerBy, reasonOrNull: null };
  if (status === "OWNER_CONFIRMED" && paperRecord?.outcome === "SIGNED" && present(recordedAt)) {
    return { kind: "recorded", time: recordedAt, reasonOrNull: null };
  }
  if (status === "OWNER_CONFIRMED" && present(ownerAnsweredAt)) {
    return { kind: "confirmed", time: ownerAnsweredAt, reasonOrNull: null };
  }
  if (status === "OWNER_REJECTED" && paperRecord?.outcome === "NOT_SIGNED" && present(recordedAt)) {
    return { kind: "notSigned", time: recordedAt, reasonOrNull: paperRecord.notSignedReason ?? null };
  }
  if (status === "OWNER_REJECTED" && present(ownerAnsweredAt)) {
    return { kind: "rejected", time: ownerAnsweredAt, reasonOrNull: version.ownerRejectionReason ?? null };
  }
  return null;
}

/** `Record` over the generated union: a refusal reason without a text fails `npm run typecheck` (S11-D7). */
const REFUSAL_REASON_TEXT: Record<ActivationRefusalType, EligibilityKey> = {
  DOCUMENT_DIFFERS: "activation.refusal.DOCUMENT_DIFFERS",
  SIGNER_NOT_OWNER: "activation.refusal.SIGNER_NOT_OWNER",
  RECORD_WRONG: "activation.refusal.RECORD_WRONG",
  OWNER_DENIED: "activation.refusal.OWNER_DENIED",
};

/** The text of a refusal's reason type: the dialog's choice texts, "Another reason" for a type this UI does not know. */
function refusalReason(type: string | null | undefined): Phrase {
  if (typeof type === "string" && Object.hasOwn(REFUSAL_REASON_TEXT, type)) {
    return { key: REFUSAL_REASON_TEXT[type as ActivationRefusalType] };
  }
  return { key: "versionActivation.reasonOther" };
}

/**
 * The activation lines of a version (brokerage-agreement E05-S6, S6-D3, S6-D4, S6-D22): activated with its start date,
 * or in effect, from its state; an EFFECTIVE version of an EXPIRED or TERMINATED agreement was in effect until the
 * agreement ended (E05-S8, S8-D16, E05S8-P11); the signed document's number, date and Sunvibe's signatory for an
 * old activation; the time of the manager's call to the owner for an activation on the paper record (E05-S11, S11-D6);
 * the reason and the note for a refusal. A line whose time or value the answer leaves out is not shown.
 */
function activationLines(
  version: BrokerageAgreementVersion,
  activation: BrokerageAgreementVersionActivation,
  agreementStatus: string | undefined,
): VersionActivationLines {
  const decidedAt = present(activation.decidedAt) ? activation.decidedAt : null;
  const { documentNumber, signedOn, sunvibeSignatoryName, sunvibeSignatoryTitle, refusalNote } = activation;
  let first: Phrase | null = null;
  if (decidedAt !== null && version.status === "ACTIVATED") {
    first = { key: "versionActivation.activated", values: { date: calendarDateText(version.startDate ?? "") } };
  } else if (decidedAt !== null && version.status === "EFFECTIVE") {
    first = endedWithAgreement(version.status, agreementStatus)
      ? { key: "versionActivation.ended" }
      : { key: "versionActivation.effective" };
  }
  const document: Phrase | null =
    activation.decision === "ACTIVATED" &&
    present(documentNumber) &&
    present(signedOn) &&
    present(sunvibeSignatoryName) &&
    present(sunvibeSignatoryTitle)
      ? {
          key: "versionActivation.document",
          values: {
            number: documentNumber,
            date: calendarDateText(signedOn),
            name: sunvibeSignatoryName,
            title: sunvibeSignatoryTitle,
          },
        }
      : null;
  const refused = activation.decision === "REFUSED";
  const lines: VersionActivationLines = {
    decidedAt,
    first,
    document,
    refusal:
      refused && decidedAt !== null
        ? { key: "versionActivation.refused", values: { reason: refusalReason(activation.refusalType) } }
        : null,
    note: refused && present(refusalNote) && refusalNote.trim() !== "" ? refusalNote : null,
  };
  // The key only when the record holds the call time, so an old record's lines read as before (section 6).
  if (activation.decision === "ACTIVATED" && present(activation.ownerCalledAt)) lines.calledAt = activation.ownerCalledAt;
  return lines;
}

/**
 * Turns the detail answer into the page's model (brokerage-agreement E05-S2, spec section 6), by kind and status, never
 * by message: 200 → the header, the versions by number with their content and the owner's answer (E05-S5), whether the
 * viewer may edit the draft (E05-S3) or open a new one (E05-S5); 404 and 403 → not available; any other failure → a
 * retry with its support code; no session → the session screens.
 */
export function agreementAfter(result: ApiResult<BrokerageAgreementDetail>): AgreementModel {
  if (result.ok) {
    const { status, transactionType, unitCode, createdAt, basisLeadId, versions, dataVersion, viewerIsAssignedSale } =
      result.data;
    const agreement: AgreementHeader = {
      statusKey: agreementStatusText(status ?? ""),
      transactionTypeKey: transactionTypeText(transactionType ?? ""),
      unitCode: unitCode ?? null,
      createdAt: createdAt ?? null,
      leadPath: basisLeadId === undefined ? null : `/workspace/owner-leads/${basisLeadId}`,
    };
    const rows = (versions ?? [])
      .map((version): VersionRow => {
        const content = versionContent(version);
        const row: VersionRow = {
          versionNo: version.versionNo ?? 0,
          statusKey: versionBadgeText(version.status ?? "", status),
          startText: calendarDateText(version.startDate ?? ""),
          endText: calendarDateText(version.endDate ?? ""),
          content,
          // Both panels read one "proposed" flag (brokerage-agreement S4-D15, E05S4-P4).
          fee: feePolicyModel(version.feePolicy, content.proposed),
          sentAt: version.sentAt ?? null,
          answer: answerOf(version),
        };
        // The key only when the answer holds the decision, so an answer of today gives today's row (S6-D8).
        if (version.activation !== null && version.activation !== undefined) {
          row.activation = activationLines(version, version.activation, status);
        }
        // The key only for a SIGNED record, so a version without one gives today's row (section 6).
        const record = paperRecordLines(version.paperRecord);
        if (record !== null) row.paperRecord = record;
        return row;
      })
      .sort((a, b) => a.versionNo - b.versionNo);
    const knownVersion = dataVersion ?? null;
    const pending = draftOf(versions ?? []);
    const canEditDraft =
      viewerIsAssignedSale === true && status === "DRAFTING" && knownVersion !== null && pending !== null;
    const canOpenDraft =
      viewerIsAssignedSale === true &&
      status === "DRAFTING" &&
      knownVersion !== null &&
      !(versions ?? []).some((version) => PENDING_STATUSES.has(version.status ?? ""));
    const ready: Extract<AgreementModel, { kind: "ready" }> = {
      kind: "ready",
      agreement,
      versions: rows,
      dataVersion: knownVersion,
      canEditDraft,
      canOpenDraft,
      draft: canEditDraft ? pending : null,
    };
    // Each new key only when its source is in the answer, never null or undefined, so an answer without the E05-S6
    // properties gives exactly today's model (S6-D8, S6-D22).
    if (result.data.advertising !== null && result.data.advertising !== undefined) {
      // The ENDED line by the agreement's state (S8-D16); an answer without one reads as an unknown state.
      ready.advertising = advertisingModel(result.data.advertising, status ?? null);
    }
    const activation = activationModel(result.data);
    if (activation !== null) ready.activation = activation;
    // An answer without the E05-S8 properties, or with none set, gives exactly today's model (S8-D11, S6-D8).
    const stop = stopModel(result.data);
    if (stop !== null) ready.stop = stop;
    const photoConsent = photoConsentModel(result.data);
    if (photoConsent !== undefined) ready.photoConsent = photoConsent;
    // Only while the latest version awaits its record with the statement (E05-S11), so other answers give today's model.
    const part = paperRecordPart(result.data);
    if (part !== null) ready.paperRecord = { part, viewerIsAssignedSale: viewerIsAssignedSale === true };
    return ready;
  }
  switch (result.kind) {
    case "signed-out":
    case "unavailable":
      return { kind: "session" };
    case "network":
      return { kind: "error" };
    case "http":
      if (NOT_FOUND_STATUSES.has(result.status)) return { kind: "not-found" };
      return result.correlationId === undefined ? { kind: "error" } : { kind: "error", correlationId: result.correlationId };
  }
}
