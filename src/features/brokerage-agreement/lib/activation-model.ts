import type { BrokerageAgreementDetail, BrokerageAgreementVersion } from "../types";

import { type PaperRecordLines, paperRecordLines } from "./paper-record-model";

/**
 * The activation part of the staff page (brokerage-agreement US-3 AC-1, S6-D8, S6-D22; E05-S11 S11-D6, S11-D16), by the
 * basis of the version awaiting activation, never by the statement the detail answers.
 * `decide`: a version whose signed agreement was recorded (a SIGNED paper record), for a viewer who may decide (a hint,
 * the server decides): its number, when the record was made and until when it may be activated (instants in UTC), the
 * statement to make, the record's values to compare with the original, and, when the version's fee is free of charge,
 * its reason for the check against the signed document (BR-7).
 * `refuseOnly`: a version the owner confirmed online before signed agreements were recorded (no paper record and an
 * online answer): it cannot be activated, a viewer who may decide may only refuse it (S11-D16).
 * `waiting`: anyone else reading the page sees until when it waits.
 */
export type ActivationModel =
  | {
      kind: "decide";
      versionNo: number;
      recordedAt: string;
      activateBy: string;
      statementVersion: string;
      statementText: string;
      /** Set only when the version's fee formula is FREE; `reason` null when the answer holds none. */
      freeFee: { reason: string | null } | null;
      /** The SIGNED record's values, shown read-only above the call field (S11-D6). */
      paperRecord: PaperRecordLines;
    }
  | { kind: "refuseOnly"; versionNo: number; ownerAnsweredAt: string; activateBy: string }
  | { kind: "waiting"; activateBy: string };

const present = (value: string | null | undefined): value is string => typeof value === "string" && value.trim() !== "";

/** The version awaiting activation: an OWNER_CONFIRMED one with its deadline, the latest by number if the answer held more. */
function awaitingActivation(versions: BrokerageAgreementVersion[]): (BrokerageAgreementVersion & { activateBy: string }) | null {
  let latest: (BrokerageAgreementVersion & { activateBy: string }) | null = null;
  for (const version of versions) {
    const { activateBy } = version;
    if (version.status !== "OWNER_CONFIRMED" || !present(activateBy)) continue;
    if (latest === null || (version.versionNo ?? 0) > (latest.versionNo ?? 0)) latest = { ...version, activateBy };
  }
  return latest;
}

/**
 * The activation part of the page from the detail (brokerage-agreement S6-D8, S6-D22, S11-D16): none without a confirmed
 * version holding its deadline. An old-path version (no paper record, the owner's online answer time) is `refuseOnly` for
 * a viewer who may decide, whatever statement the detail answers; anyone else keeps today's rule, the waiting line only
 * with a usable statement. A version on the paper basis needs a usable statement (absent, null, or a blank version or
 * text gives nothing); then the section for a viewer who may decide and a SIGNED record with its time, the waiting line
 * otherwise. No time is compared with the browser's clock: the server answers the statement only while a version awaits
 * activation.
 */
export function activationModel(detail: BrokerageAgreementDetail): ActivationModel | null {
  const version = awaitingActivation(detail.versions ?? []);
  if (version === null) return null;
  const statementVersion = detail.activationStatement?.version;
  const statementText = detail.activationStatement?.text;
  const usable =
    present(statementVersion) && present(statementText) ? { version: statementVersion, text: statementText } : null;
  const decides = detail.viewerMayDecideActivation === true;
  const { ownerAnsweredAt, paperRecord } = version;

  if ((paperRecord === null || paperRecord === undefined) && present(ownerAnsweredAt)) {
    if (decides) {
      return { kind: "refuseOnly", versionNo: version.versionNo ?? 0, ownerAnsweredAt, activateBy: version.activateBy };
    }
    return usable === null ? null : { kind: "waiting", activateBy: version.activateBy };
  }

  if (usable === null) return null;
  const recordedAt = paperRecord?.recordedAt;
  const lines = paperRecordLines(paperRecord);
  if (!decides || lines === null || !present(recordedAt)) return { kind: "waiting", activateBy: version.activateBy };
  const formula = version.feePolicy?.formula;
  return {
    kind: "decide",
    versionNo: version.versionNo ?? 0,
    recordedAt,
    activateBy: version.activateBy,
    statementVersion: usable.version,
    statementText: usable.text,
    freeFee: formula?.type === "FREE" ? { reason: present(formula.freeReason) ? formula.freeReason : null } : null,
    paperRecord: lines,
  };
}
