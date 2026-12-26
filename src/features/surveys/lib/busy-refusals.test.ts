import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "@/i18n/messages/en.json";

import { deselectErrorText, mediaErrorText } from "./checklist/media-messages";
import { checklistStartFailure } from "./checklist/start-flow";
import { submitFailureStep } from "./checklist/submission-model";
import { toChecklistUiError } from "./checklist-ui-error";
import { toMediaUiError } from "./media-ui-error";
import { requalifyFailure } from "./survey/requalify-form";
import { surveyFailure } from "./survey/survey-failure";
import { toSurveyUiError } from "./survey-ui-error";

const refused = (status: number, code: string) => ({ ok: false as const, kind: "http" as const, status, code, fieldErrors: [], retryAfterSeconds: 2, correlationId: "c-1" });
const busy = { unit: "seconds", count: 2 };
const t = createTranslator({ locale: "en", messages: en, namespace: "OwnerLeads" });
const WAIT = "Wait 2 seconds, then try again.";

describe("a command the busy server did not take (SV-485)", () => {
  it.each([
    [503, "CHANGE_IN_PROGRESS"],
    [429, "RATE_LIMITED"],
  ])("busy_%s_%s_everyFlowPassesTheWaitOn", (status, code) => {
    const result = refused(status, code);
    expect(surveyFailure(toSurveyUiError(result)!, {})).toEqual({ kind: "message", message: "failed", reload: false, busy, correlationId: "c-1" });
    // A mark sent before may have been stored: this dialog reads all the same.
    expect(requalifyFailure(result)).toEqual({ kind: "message", message: "failed", reload: true, busy, correlationId: "c-1" });
    const checklist = toChecklistUiError(result)!;
    expect(checklistStartFailure(checklist)).toMatchObject({ kind: "message", reload: false, busy });
    expect(submitFailureStep(checklist)).toMatchObject({ kind: "message", reload: false, busy });
    for (const call of ["remove", "hold"] as const) expect(toMediaUiError(result, call)).toMatchObject({ busy });
  });

  it("busy_aPhotoCommand_saysHowLongToWait_butABudgetOfADeselectionKeepsItsOwnWords", () => {
    const error = toMediaUiError(refused(429, "RATE_LIMITED"), "remove")!;
    expect([mediaErrorText(error, t), deselectErrorText(error, t)].every((text) => text?.includes(WAIT))).toBe(true);
    const budget = { ...refused(429, "RATE_LIMITED"), fieldErrors: [{ field: "budget", message: "server text" }] };
    expect(deselectErrorText(toMediaUiError(budget, "remove")!, t)).toBe(t("checklist.media.carried.rateLimited", { minutes: 1 }));
  });

  // An earlier try with a lost answer may have been stored: the words speak of this request only.
  it("busy_theWords_claimNothingAboutWhatIsStored", () => {
    for (const texts of [en.OwnerLeads.errors.busy, en.SaleTerritories.errors.busy]) expect(texts).not.toMatch(/nothing|not saved|no change/i);
  });

  it("busy_anUploadWaitsInTheQueue_withItsOwnWords", () => {
    expect(toMediaUiError(refused(503, "CHANGE_IN_PROGRESS"), "create")).toEqual({ kind: "busy", retryAfterSeconds: 2, correlationId: "c-1" });
  });
});
