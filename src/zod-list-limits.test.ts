import { describe, expect, it } from "vitest";
import type { z } from "zod";

import { draftEditSchema, MAX_FEES } from "./features/brokerage-agreement/schemas/draft-edit.schema";
import { feePolicySchema, MAX_TIERS } from "./features/brokerage-agreement/schemas/fee-policy.schema";
import { DECISION_CHECKS_MAX, DECISION_LIST_MAX, DECISION_PHOTOS_MAX, reviewDecisionSchema } from "./features/listing-publish/schemas/review-decision.schema";

// SV-240, GHSA-mrhx-c7xc-m3w5: up to zod 4.6.5 a list above its `.max()` was read to its end, with one issue or more
// for each bad element, before its size was refused. From 4.6.6 the size is checked first, and the rules of the list
// and of the form around it wait until the size is right. Every list our schemas read has a `.max()`; these tests hold
// what each one reports at, and above, its maximum. They sit outside the features because they check the installed zod
// over the lists of several of them; for that reason only, they import the schemas by path, which no entry exports.

/** Where each issue is and its message, in order. */
function issuesOf(schema: z.ZodType, value: unknown): { at: string; message: string }[] {
  const result = schema.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => ({ at: issue.path.join("."), message: issue.message }));
}

const DRAFT = { monthlyRent: "", depositBasis: "", depositMonths: "", depositAmount: "", minimumTermMonths: "", paymentPeriodMonths: "" };
const POLICY = { formula: { kind: "" }, dueDays: "", renewal: { kind: "" }, earlyLeaseEnd: { kind: "" }, protectionDays: "" };
const DECISION = { outcome: "NEEDS_CHANGES", checks: [], changeReasons: [], rejectionGroup: null, note: "" };

type ListCase = {
  name: string;
  schema: z.ZodType;
  max: number;
  /** The whole form around the list. */
  form: (list: unknown[]) => unknown;
  good: (index: number) => unknown;
  bad: unknown;
  /** The one problem of a list above its maximum. */
  tooMany: { at: string; message: string };
};

const LISTS: ListCase[] = [
  {
    name: "the fees of a draft",
    schema: draftEditSchema,
    max: MAX_FEES,
    form: (rows) => ({ ...DRAFT, fees: { kind: "list", rows } }),
    good: () => ({ basis: "INCLUDED", name: "Water" }),
    bad: { basis: "AMOUNT", name: "", amount: "0", chargeUnit: "" },
    tooMany: { at: "fees.rows", message: "tooManyFees" },
  },
  {
    name: "the tiers of a fee policy",
    schema: feePolicySchema,
    max: MAX_TIERS,
    form: (tiers) => ({ ...POLICY, formula: { kind: "PERCENT_OF_RENT", tiers } }),
    good: (index) => ({ fromMonths: String(index + 1), percent: "50" }),
    bad: { fromMonths: "0", percent: "0" },
    tooMany: { at: "formula.tiers", message: "tooManyTiers" },
  },
  {
    name: "the checks of a review decision",
    schema: reviewDecisionSchema,
    max: DECISION_CHECKS_MAX,
    form: (checks) => ({ ...DECISION, checks }),
    good: () => "NO_FRAUD_SIGNS",
    // Any code of the server's checklist is accepted (SV-413), so a bad element is one that is not text.
    bad: 0,
    tooMany: { at: "checks", message: "checks" },
  },
  {
    name: "the change reasons of a review decision",
    schema: reviewDecisionSchema,
    max: DECISION_LIST_MAX,
    form: (changeReasons) => ({ ...DECISION, changeReasons }),
    good: () => "OTHER",
    bad: "NOT_A_REASON",
    tooMany: { at: "changeReasons", message: "changeReasons" },
  },
  {
    name: "the photos a review decision does not accept",
    schema: reviewDecisionSchema,
    max: DECISION_PHOTOS_MAX,
    form: (notAcceptedPhotoIds) => ({ ...DECISION, notAcceptedPhotoIds }),
    good: (index) => `P${index}`,
    bad: 0,
    tooMany: { at: "notAcceptedPhotoIds", message: "notAcceptedPhotoIds" },
  },
];

const times = (count: number, element: (index: number) => unknown): unknown[] => Array.from({ length: count }, (_, index) => element(index));

describe.each(LISTS)("$name, read by zod (SV-240)", ({ schema, max, form, good, bad, tooMany }) => {
  it("atItsMaximum_passes_andOneMoreIsOneProblemOfTheList", () => {
    expect(issuesOf(schema, form(times(max, good)))).toEqual([]);
    expect(issuesOf(schema, form(times(max + 1, good)))).toEqual([tooMany]);
  });

  it("atItsMaximum_everyBadElementIsReported", () => {
    const places = issuesOf(schema, form(times(max, () => bad))).map((issue) => issue.at);
    expect(places).not.toContain(tooMany.at);
    for (let index = 0; index < max; index += 1) {
      const element = `${tooMany.at}.${index}`;
      expect(places.some((at) => at === element || at.startsWith(`${element}.`)), element).toBe(true);
    }
  });

  it("aboveItsMaximum_elementsAreNotRead: a thousand bad elements are one issue, the size", () => {
    expect(issuesOf(schema, form(times(1000, () => bad)))).toEqual([tooMany]);
  });
});

describe("the rules beside a list, read by zod (SV-240)", () => {
  const badDeposit = (fees: number) => ({
    ...DRAFT,
    depositBasis: "MONTHS",
    depositMonths: "13",
    fees: { kind: "list", rows: times(fees, () => ({ basis: "INCLUDED", name: "Water" })) },
  });
  /** Tiers that all start at 1 month, so each one after the first breaks the order. */
  const sameStart = (tiers: number) => ({
    ...POLICY,
    formula: { kind: "PERCENT_OF_RENT", tiers: times(tiers, () => ({ fromMonths: "1", percent: "50" })) },
  });

  it("atTheMaximum_theRulesRun", () => {
    expect(issuesOf(draftEditSchema, badDeposit(MAX_FEES))).toEqual([{ at: "depositMonths", message: "depositMonths" }]);
    expect(issuesOf(feePolicySchema, sameStart(MAX_TIERS))).toEqual(
      times(MAX_TIERS - 1, (index) => ({ at: `formula.tiers.${index + 1}.fromMonths`, message: "tierOrder" })),
    );
  });

  it("aboveTheMaximum_theRulesWaitForTheSize", () => {
    expect(issuesOf(draftEditSchema, badDeposit(MAX_FEES + 1))).toEqual([{ at: "fees.rows", message: "tooManyFees" }]);
    expect(issuesOf(feePolicySchema, sameStart(MAX_TIERS + 1))).toEqual([{ at: "formula.tiers", message: "tooManyTiers" }]);
  });
});
