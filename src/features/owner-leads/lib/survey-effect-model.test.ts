import { describe, expect, it } from "vitest";
import type { LeadStatus } from "@/features/lead-shared";
import type { SurveyState } from "@/features/surveys/client";

import { reassignEffect, stopEffect } from "./survey-effect-model";

const START = "2026-12-24T02:00:00Z";
const LOADING: SurveyState = { state: "loading" };
const FAILED: SurveyState = { state: "error", error: { kind: "retry" } };
const NONE: SurveyState = {
  state: "ready",
  block: { appointments: [{ id: "A-1", status: "VISITED", startAt: START, surveyorUserId: "u-lan" }] },
};
const SCHEDULED: SurveyState = {
  state: "ready",
  block: {
    appointments: [
      { id: "A-2", status: "SCHEDULED", startAt: START, surveyorUserId: "u-lan", confirmation: { state: "CONFIRMED" } },
      { id: "A-1", status: "VISITED", startAt: "2026-12-20T02:00:00Z", surveyorUserId: "u-lan" },
    ],
  },
};
const TARGETS: LeadStatus[] = ["ON_HOLD", "DUPLICATE", "REJECTED", "WITHDRAWN"];

describe("stopEffect: what On Hold and a close do to the survey (survey-schedule BR-3)", () => {
  it.each(TARGETS)("cancels the scheduled survey of a Survey Scheduled lead: %s", (target) => {
    expect(stopEffect("SURVEY_SCHEDULED", target, SCHEDULED)).toEqual({ kind: "cancels", startAt: START });
  });

  it.each(TARGETS)("cancels nothing when no survey is scheduled: %s", (target) => {
    expect(stopEffect("SURVEY_SCHEDULED", target, NONE)).toBeNull();
  });

  it("does not guess while the survey is loading or could not be read", () => {
    for (const survey of [LOADING, FAILED]) {
      expect(stopEffect("SURVEY_SCHEDULED", "ON_HOLD", survey)).toEqual({ kind: "unknown" });
    }
  });

  // The API touches the survey only when the lead leaves Survey Scheduled.
  it("says nothing for a lead in any other status", () => {
    for (const status of ["NEW", "ASSIGNED", "CONTACTED", "QUALIFIED", "ON_HOLD"] as const) {
      for (const survey of [LOADING, FAILED, NONE, SCHEDULED]) expect(stopEffect(status, "REJECTED", survey)).toBeNull();
    }
    expect(stopEffect(undefined, "REJECTED", SCHEDULED)).toBeNull();
  });

  it("says nothing for a target that neither holds nor closes", () => {
    expect(stopEffect("SURVEY_SCHEDULED", "CONTACTED", SCHEDULED)).toBeNull();
  });
});

describe("reassignEffect: what a reassignment does to the survey (survey-schedule US-2 AC-3)", () => {
  const lead = { status: "SURVEY_SCHEDULED", assignedUserId: "u-lan" } as const;

  it("moves the scheduled survey to the new person, and says whether the owner had confirmed it", () => {
    expect(reassignEffect(lead, "u-minh", SCHEDULED)).toEqual({ kind: "moves", startAt: START, confirmed: true });
    const unconfirmed: SurveyState = {
      state: "ready",
      block: { appointments: [{ id: "A-2", status: "SCHEDULED", startAt: START, surveyorUserId: "u-lan", confirmation: { state: "UNCONFIRMED" } }] },
    };
    expect(reassignEffect(lead, "u-minh", unconfirmed)).toEqual({ kind: "moves", startAt: START, confirmed: false });
  });

  it("says nothing with no survey scheduled, nobody picked or the same person", () => {
    expect(reassignEffect(lead, "u-minh", NONE)).toBeNull();
    expect(reassignEffect(lead, "", SCHEDULED)).toBeNull();
    expect(reassignEffect(lead, "u-lan", SCHEDULED)).toBeNull();
  });

  it("says nothing when the survey already is the new person's, which leaves it as it is", () => {
    expect(reassignEffect({ ...lead, assignedUserId: "u-hoa" }, "u-lan", SCHEDULED)).toBeNull();
  });

  // The API moves a survey on a reassignment only, not on the first assignment.
  it("says nothing for a lead nobody holds", () => {
    expect(reassignEffect({ status: "NEW", assignedUserId: null }, "u-minh", SCHEDULED)).toBeNull();
  });

  it("does not guess while the survey is unknown, and only where one can be scheduled", () => {
    for (const survey of [LOADING, FAILED]) {
      expect(reassignEffect(lead, "u-minh", survey)).toEqual({ kind: "unknown" });
      expect(reassignEffect({ ...lead, status: "CONTACTED" }, "u-minh", survey)).toBeNull();
    }
  });
});
