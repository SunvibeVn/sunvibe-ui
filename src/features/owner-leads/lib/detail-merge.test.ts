import { describe, expect, it } from "vitest";
import type { LeadActivity, LeadDetail, LeadSummary } from "@/features/lead-shared";

import type { LeadNoteResult } from "../types";
import { applyChecklistStart, applySurveyCommandResult, mergeNoteResult, mergeSummary, surveyActivity } from "./detail-merge";

const detail: LeadDetail = {
  id: "L1",
  requestCode: "SV-AAAA-BBBB",
  status: "ASSIGNED",
  version: 3,
  phone: "0909123456",
  contactName: "An",
  assignedUserId: "U1",
  assignedUserName: "Bình",
  nextActionAt: "2026-10-20T02:00:00Z",
};

const noteActivity: LeadActivity = {
  type: "NOTE_ADDED",
  occurredAt: "2026-10-18T03:00:00Z",
  note: "Gọi lại sau",
  actorUserId: "U1",
  actorName: "Bình",
};

describe("mergeNoteResult (C-36: the 201 body updates the page, no reload)", () => {
  const lead: LeadSummary = {
    id: "L1",
    status: "ASSIGNED",
    version: 4,
    assignedUserId: "U1",
    assignedUserName: "Bình",
    nextActionAt: "2026-10-25T02:00:00Z",
    lastActivityAt: "2026-10-24T02:00:00Z",
  };

  it("takes version and next action from the lead, keeping the contact data", () => {
    const next = mergeNoteResult(detail, { activity: noteActivity, lead });
    expect(next.version).toBe(4);
    expect(next.nextActionAt).toBe("2026-10-25T02:00:00Z");
    expect(next.phone).toBe("0909123456");
    expect(next.requestCode).toBe("SV-AAAA-BBBB");
  });

  it("copes with a body without activity or lead", () => {
    expect(mergeNoteResult(detail, {} as LeadNoteResult)).toEqual(detail);
  });

  it("leaves the entry of the answer to the History, which holds its own", () => {
    expect(mergeNoteResult(detail, { activity: noteActivity })).toEqual(detail);
  });
});

describe("mergeSummary (version from every 2xx, even if the reload that follows fails)", () => {
  it("takes status, version, assignee and next action; an absent next action means none", () => {
    const next = mergeSummary(detail, { id: "L1", status: "REJECTED", version: 5, assignedUserId: "U1", lastActivityAt: "2026-10-24T02:00:00Z" });
    expect(next.status).toBe("REJECTED");
    expect(next.version).toBe(5);
    expect(next.nextActionAt).toBeUndefined();
    expect(next.assignedUserName).toBeUndefined();
    expect(next.phone).toBe("0909123456");
  });
});

describe("applySurveyCommandResult (A-23: the answer updates the page, no reload)", () => {
  const booked = {
    type: "SURVEY_BOOKED" as const,
    actorUserId: "U1",
    actorName: "Bình",
    fromStatus: "ASSIGNED",
    toStatus: "SURVEY_SCHEDULED",
    note: null,
    nextActionAt: null,
    occurredAt: "2026-10-23T03:00:00Z",
    referenceId: "A1",
    referenceNo: 1,
  };

  it("takes status and version from the answer, and nothing else", () => {
    const result = { lead: { id: "L1", status: "SURVEY_SCHEDULED" as const, version: 4 }, historyEntry: booked };
    const merged = applySurveyCommandResult(detail, result);
    expect(merged.status).toBe("SURVEY_SCHEDULED");
    expect(merged.version).toBe(4);
    expect(merged).toEqual({ ...detail, status: "SURVEY_SCHEDULED", version: 4 });
  });

  it("changes nothing for a no-op answer (no history row)", () => {
    expect(applySurveyCommandResult(detail, { lead: { status: "ASSIGNED", version: 3 }, historyEntry: null })).toBe(detail);
  });

  it("keeps status and version when the answer has none", () => {
    const merged = applySurveyCommandResult(detail, { historyEntry: booked });
    expect(merged.status).toBe("ASSIGNED");
    expect(merged.version).toBe(3);
  });
});

describe("surveyActivity (the History row a survey or checklist answer brings)", () => {
  const booked = {
    type: "SURVEY_BOOKED" as const,
    actorUserId: "U1",
    actorName: "Bình",
    fromStatus: "ASSIGNED",
    toStatus: "SURVEY_SCHEDULED",
    note: null,
    nextActionAt: null,
    occurredAt: "2026-10-23T03:00:00Z",
    referenceId: "A1",
    referenceNo: 1,
  };

  it("surveyActivity_surveyEntry_keepsActorStatusesAndReference", () => {
    expect(surveyActivity(booked)).toEqual({
      type: "SURVEY_BOOKED",
      actorUserId: "U1",
      actorName: "Bình",
      fromStatus: "ASSIGNED",
      toStatus: "SURVEY_SCHEDULED",
      occurredAt: "2026-10-23T03:00:00Z",
      referenceId: "A1",
      referenceNo: 1,
    });
  });

  it("surveyActivity_unknownStatus_isNoStatus", () => {
    const row = surveyActivity({ ...booked, fromStatus: null, toStatus: "SOMETHING" });
    expect([row.fromStatus, row.toStatus]).toEqual([undefined, undefined]);
  });

  it("surveyActivity_checklistEntry_keepsItsReference", () => {
    const row = surveyActivity({
      type: "CHECKLIST_STARTED",
      actorUserId: "U1",
      actorName: "Bình",
      occurredAt: "2026-10-24T02:00:00Z",
      referenceId: "C1",
      referenceNo: 1,
      referenceDetail: null,
      fromStatus: null,
      toStatus: null,
    });
    expect(row).toMatchObject({ type: "CHECKLIST_STARTED", referenceId: "C1", referenceNo: 1, referenceDetail: null, occurredAt: "2026-10-24T02:00:00Z" });
  });
});

describe("applyChecklistStart (survey-checklist spec 6.1: no reload after a start)", () => {
  const started = {
    lead: { id: "L1", status: "SURVEY_SCHEDULED" as const, version: 4, lastActivityAt: "2026-10-24T02:00:00Z" },
    historyEntry: {
      type: "CHECKLIST_STARTED" as const,
      actorUserId: "U1",
      actorName: "Bình",
      occurredAt: "2026-10-24T02:00:00Z",
      referenceId: "C1",
      referenceNo: 1,
      referenceDetail: null,
      fromStatus: null,
      toStatus: null,
    },
  };

  it("keeps the lead's status and version, and takes nothing of the History row", () => {
    const surveyed = { ...detail, status: "SURVEY_SCHEDULED" as const, version: 4 };
    const next = applyChecklistStart(surveyed, started);
    expect(next.version).toBe(4);
    expect(next).toEqual(surveyed);
  });

  it("leaves the detail as it is without a History row", () => {
    const same = { ...detail };
    expect(applyChecklistStart(same, { lead: started.lead, historyEntry: undefined })).toBe(same);
  });
});
