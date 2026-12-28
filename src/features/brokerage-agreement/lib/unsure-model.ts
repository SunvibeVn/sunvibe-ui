import type { BrokerageAgreementPhotoConsentWithdrawalRequest } from "../types";

import type { AgreementModel } from "./agreement-model";
import { type PhotoConsentLine, photoConsentLine } from "./photo-consent-model";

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

/** The records on the page that say what `sent` says, newest first; blanks around the source count for neither side. */
function recordsLike(model: Ready, sent: BrokerageAgreementPhotoConsentWithdrawalRequest): PhotoConsentLine[] {
  return (model.photoConsent?.lines ?? []).filter((line) => {
    const { recordedAt } = line.phrase.values ?? {};
    const expected = photoConsentLine({ ...sent, source: sent.source.trim() }, String(recordedAt));
    return same({ ...line, source: line.source?.trim() ?? null }, expected);
  });
}

/** Whether the page holds a record like `sent` that it did not hold before; the list shows only the newest ones. */
function recordedSince(before: Ready, after: Ready, sent: BrokerageAgreementPhotoConsentWithdrawalRequest): boolean {
  const now = recordsLike(after, sent);
  const then = recordsLike(before, sent);
  return now.length > then.length || (now.length > 0 && !same(now[0], then[0]));
}

/**
 * Whether the form that asked still stands on the page read after an unknown outcome (SV-523): the command is still
 * offered, for the same thing the person decided on. A form that no longer stands goes, and the page says why; one that
 * stands keeps what was typed and may send again.
 *
 * A second try is refused by the server when the first was stored: by the state (a suspension, an end, a new
 * agreement) or by the data version (every other one). A photo withdrawal alone would be recorded twice, so its form goes
 * once the page holds the record it sent. Every other form goes with any change of the agreement: nobody ends, activates
 * or locks what they have not read. Only the edit form stays, with the data version it was opened with, and says so.
 */
export function stillOffered(before: Ready, after: Ready, asked: AskedCommand): boolean {
  if (typeof asked === "object") {
    const { photoWithdrawal: sent } = asked;
    return after.photoConsent?.mayRecord === true && !recordedSince(before, after, sent);
  }
  if (asked === "editDraft") return after.canEditDraft;
  if (after.dataVersion !== before.dataVersion) return false;
  const actions = after.stop?.actions;
  switch (asked) {
    case "suspend":
    case "release":
    case "cancel":
      return actions?.[asked] === true;
    case "terminate":
      return (actions?.terminateTypes.length ?? 0) > 0;
    case "openDraft":
      return after.canOpenDraft;
    case "sendDraft":
      return after.canEditDraft;
    case "activation":
      return same(after.activation, before.activation);
    case "paperRecord":
      return after.paperRecord?.viewerIsAssignedSale === true && same(after.paperRecord, before.paperRecord);
  }
}
