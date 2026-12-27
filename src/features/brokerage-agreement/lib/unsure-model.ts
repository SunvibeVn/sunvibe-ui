import type { BrokerageAgreementPhotoConsentWithdrawalRequest } from "../types";

import type { AgreementModel } from "./agreement-model";
import { photoConsentLine } from "./photo-consent-model";

/** The command whose outcome is not known, as its form names it; a photo withdrawal with the record it sent. */
export type AskedCommand =
  | "suspend"
  | "release"
  | "terminate"
  | "cancel"
  | "openDraft"
  | "editDraft"
  | "sendDraft"
  | "activation"
  | "paperRecord"
  | { photoWithdrawal: BrokerageAgreementPhotoConsentWithdrawalRequest };

type Ready = Extract<AgreementModel, { kind: "ready" }>;

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** How many records on the page say what `sent` says. */
function recordsLike(model: Ready, sent: BrokerageAgreementPhotoConsentWithdrawalRequest): number {
  return (model.photoConsent?.lines ?? []).filter((line) => {
    const { recordedAt } = line.phrase.values ?? {};
    return same(line, photoConsentLine({ ...sent, source: sent.source.trim() }, String(recordedAt)));
  }).length;
}

/**
 * Whether the form that asked still stands on the page read after an unknown outcome (SV-523): the command is still
 * offered, for the same thing the person decided on. A form that no longer stands goes, and the page says why; one that
 * stands keeps what was typed and may send again.
 *
 * A second try is refused by the server when the first was stored: by the state (a suspension, an end, a new
 * agreement) or by the data version (every other one). A photo withdrawal alone would be recorded twice, so its form goes
 * once the page holds the record it sent. Locking, cancelling and opening a draft hold nothing typed: they go with any
 * change, so that nobody locks a draft they have not read. The edit form stays with the data version it was opened with.
 */
export function stillOffered(before: Ready, after: Ready, asked: AskedCommand): boolean {
  if (typeof asked === "object") {
    const { photoWithdrawal: sent } = asked;
    return after.photoConsent?.mayRecord === true && recordsLike(after, sent) <= recordsLike(before, sent);
  }
  const unchanged = after.dataVersion !== null && after.dataVersion === before.dataVersion;
  switch (asked) {
    case "suspend":
      return after.stop?.actions.suspend === true;
    case "release":
      return after.stop?.actions.release === true && after.dataVersion !== null && same(after.stop.lines, before.stop?.lines);
    case "terminate":
      return (after.stop?.actions.terminateTypes.length ?? 0) > 0;
    case "cancel":
      return unchanged && after.stop?.actions.cancel === true;
    case "openDraft":
      return unchanged && after.canOpenDraft;
    case "sendDraft":
      return unchanged && after.canEditDraft;
    case "editDraft":
      return after.canEditDraft;
    case "activation":
      return after.dataVersion !== null && same(activationOf(after), activationOf(before)) && activationOf(after) !== null;
    case "paperRecord":
      return after.paperRecord?.viewerIsAssignedSale === true && same(paperOf(after), paperOf(before));
  }
}

/** The version and the statement a manager decides on; null when the page offers no decision. */
function activationOf({ activation }: Ready) {
  if (activation === undefined || activation.kind === "waiting") return null;
  return [activation.kind, activation.versionNo, activation.kind === "decide" ? activation.statementVersion : null];
}

/** The version and the statement the signed agreement is recorded for. */
function paperOf({ paperRecord }: Ready) {
  return paperRecord === undefined ? null : [paperRecord.part.versionNo, paperRecord.part.statement.version];
}
