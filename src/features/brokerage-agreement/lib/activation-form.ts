import type { BrokerageAgreementActivationRequest } from "../types";

import type { EligibilityKey } from "./reason-text";

/**
 * The activation form without JSX (brokerage-agreement E05-S6, S6-D3; E05-S11, S11-D6, A-2): the time the manager called
 * the owner (a Vietnam wall time to the minute, `yyyy-MM-ddTHH:mm` as the `datetime-local` input gives it) and the
 * statement box. The signed document's values are the record's, never typed here. The call time is private (BR-17): it
 * lives in the form and the one request only.
 */
export type ActivationValues = {
  ownerCalledAt: string;
  statementTicked: boolean;
};

export const EMPTY_ACTIVATION_VALUES: ActivationValues = {
  ownerCalledAt: "",
  statementTicked: false,
};

/** The field of the form, named as the request names it, so an entry of a server 400 maps to it. */
export type ActivationField = "ownerCalledAt";

/** A local minute, with seconds when the input gives them. */
const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

/** Vietnam has one offset all year (A-2): the wall time the manager types is an instant at +07:00. */
const VIETNAM_OFFSET = "+07:00";

/**
 * The browser's checks (E05S6-P9 (c), S11-D6): the call time required and well formed. Its window (not after now, not
 * before the record) is the server's (the page compares no clock, S6-D22): its 400 shows the field's text.
 */
export function activationErrors(values: ActivationValues): Partial<Record<ActivationField, EligibilityKey>> {
  const errors: Partial<Record<ActivationField, EligibilityKey>> = {};
  if (!LOCAL_TIME.test(values.ownerCalledAt.trim())) errors.ownerCalledAt = "activation.errors.calledAt";
  return errors;
}

/**
 * The one request of an activation (brokerage-agreement US-3 AC-1, S6-D1, S11-D6): the data version and the statement
 * version the page read, the version's number and the call time as an instant at +07:00 (A-2); no field of the signed
 * document. Null while the statement is not ticked or a check fails.
 */
export function activationBody(
  values: ActivationValues,
  target: { versionNo: number; statementVersion: string; dataVersion: number },
): BrokerageAgreementActivationRequest | null {
  if (!values.statementTicked || Object.keys(activationErrors(values)).length > 0) return null;
  const local = values.ownerCalledAt.trim();
  const withSeconds = local.length === "yyyy-MM-ddTHH:mm".length ? `${local}:00` : local;
  return {
    expectedDataVersion: target.dataVersion,
    versionNo: target.versionNo,
    statementVersion: target.statementVersion,
    ownerCalledAt: `${withSeconds}${VIETNAM_OFFSET}`,
  };
}
