import { describe, expect, it } from "vitest";

import { type ActivationValues, activationBody, activationErrors, EMPTY_ACTIVATION_VALUES } from "./activation-form";

const VALUES: ActivationValues = { ownerCalledAt: "2026-12-10T09:30", statementTicked: true };

const TARGET = { versionNo: 2, statementVersion: "brokerage-activation-2026-12", dataVersion: 7 };

describe("activation form (brokerage-agreement E05-S6, S6-D3, E05S6-P9; E05-S11, S11-D6, A-2)", () => {
  it("activationErrors_callTimeRequired: the time of the call is required; any well-formed minute passes, the window is the server's", () => {
    expect(activationErrors(VALUES)).toEqual({});
    expect(activationErrors(EMPTY_ACTIVATION_VALUES)).toEqual({ ownerCalledAt: "activation.errors.calledAt" });
    expect(activationErrors({ ...VALUES, ownerCalledAt: "   " })).toEqual({ ownerCalledAt: "activation.errors.calledAt" });

    // The server holds the window (not after now, not before the record, S6-D22): a time long past or to come passes here.
    expect(activationErrors({ ...VALUES, ownerCalledAt: "2000-01-01T00:00" })).toEqual({});
    expect(activationErrors({ ...VALUES, ownerCalledAt: "2099-12-31T23:59" })).toEqual({});
  });

  it("activationBody_statementVersionDataVersionAndCallTime: the request holds exactly the data version, the version, the statement version and the call time as an instant at +07:00", () => {
    const body = activationBody(VALUES, TARGET);
    expect(body).toStrictEqual({
      expectedDataVersion: 7,
      versionNo: 2,
      statementVersion: "brokerage-activation-2026-12",
      ownerCalledAt: "2026-12-10T09:30:00+07:00",
    });
    // Never a field of the signed document (UF-4, UF-9).
    expect(Object.keys(body ?? {}).sort()).toEqual(["expectedDataVersion", "ownerCalledAt", "statementVersion", "versionNo"]);
  });

  it("activationBody_notTicked_none: without the statement ticked, or with an error, there is no request", () => {
    expect(activationBody({ ...VALUES, statementTicked: false }, TARGET)).toBeNull();
    expect(activationBody({ ...VALUES, ownerCalledAt: "" }, TARGET)).toBeNull();
    expect(activationBody({ ...VALUES, statementTicked: false, ownerCalledAt: "" }, TARGET)).toBeNull();
    expect(activationBody({ ...EMPTY_ACTIVATION_VALUES, statementTicked: true }, TARGET)).toBeNull();
  });
});
