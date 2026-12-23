import { describe, expect, it } from "vitest";

import {
  amountToSend,
  canChangeRequirement,
  offeredIntents,
  priceUnitOf,
  type RequirementForm,
  REQUIREMENT_DEFAULTS,
  toIntentBody,
  validateRequirement,
} from "./requirement-form";

/** 2026-10-25 10:20 in Vietnam. */
const NOW = Date.parse("2026-10-25T03:20:00Z");
const ctx = { current: "LONG_TERM_RENT", leadCreatedAt: "2026-10-20T01:00:00Z", now: NOW };

const form = (extra: Partial<RequirementForm> = {}): RequirementForm => ({
  ...REQUIREMENT_DEFAULTS,
  newIntent: "SHORT_TERM_RENT",
  amount: "800000",
  reason: "Owner wants short stays",
  basisDate: "2026-10-24",
  basisText: "Owner said so on the phone",
  ...extra,
});

describe("offeredIntents (US-5 AC-1, W15-34)", () => {
  it("offers the rental intents other than the current one, never sale", () => {
    expect(offeredIntents("LONG_TERM_RENT")).toEqual(["SHORT_TERM_RENT"]);
    expect(offeredIntents("SHORT_TERM_RENT")).toEqual(["LONG_TERM_RENT"]);
  });

  it("offers both rentals to a sale lead or one without an intent", () => {
    expect(offeredIntents("SALE")).toEqual(["SHORT_TERM_RENT", "LONG_TERM_RENT"]);
    expect(offeredIntents(undefined)).toEqual(["SHORT_TERM_RENT", "LONG_TERM_RENT"]);
  });
});

describe("priceUnitOf (US-5 AC-2)", () => {
  it("follows the chosen intent", () => {
    expect(priceUnitOf("SHORT_TERM_RENT")).toBe("NIGHT");
    expect(priceUnitOf("LONG_TERM_RENT")).toBe("MONTH");
    expect(priceUnitOf("")).toBeNull();
  });
});

describe("canChangeRequirement (spec 4.6)", () => {
  it("is open from Assigned, Contacted, On Hold and Survey Scheduled only", () => {
    for (const status of ["ASSIGNED", "CONTACTED", "ON_HOLD", "SURVEY_SCHEDULED"]) expect(canChangeRequirement(status)).toBe(true);
    for (const status of ["NEW", "DUPLICATE", "REJECTED", "WITHDRAWN", undefined]) expect(canChangeRequirement(status)).toBe(false);
  });

  it("requirementChange_hiddenWithPassed_anyStatus: a PASSED of the cycle refuses the change (survey-checklist D3-13)", () => {
    const passed = { hasPassed: true, hasSubmitted: false };
    for (const status of ["ASSIGNED", "CONTACTED", "ON_HOLD", "SURVEY_SCHEDULED", "QUALIFIED"]) {
      expect(canChangeRequirement(status, passed)).toBe(false);
    }
  });

  it("requirementChange_shownWithSubmitted: it stays allowed and ends the cycle of that revision (D3-7)", () => {
    const submitted = { hasPassed: false, hasSubmitted: true };
    for (const status of ["ON_HOLD", "SURVEY_SCHEDULED"]) expect(canChangeRequirement(status, submitted)).toBe(true);
  });
});

describe("toIntentBody (A-17)", () => {
  it("sends the price in the unit of the new intent", () => {
    expect(toIntentBody(form(), { leadVersion: 3 })).toEqual({
      expectedVersion: 3,
      newIntent: "SHORT_TERM_RENT",
      askingPrice: { amount: 800000, currency: "VND", unit: "NIGHT" },
      reason: "Owner wants short stays",
      basis: { confirmedOn: "2026-10-24", text: "Owner said so on the phone" },
    });
  });

  it("sends askingPrice: null for No price until confirmed", () => {
    expect(toIntentBody(form({ noPrice: true, amount: "123" }), { leadVersion: 3 }).askingPrice).toBeNull();
  });

  it("reads an amount typed with separators", () => {
    expect(toIntentBody(form({ newIntent: "LONG_TERM_RENT", amount: "12.000.000" }), { leadVersion: 3 }).askingPrice).toEqual({
      amount: 12000000,
      currency: "VND",
      unit: "MONTH",
    });
  });
});

describe("toIntentBody amount (SV-021, W25 U-3)", () => {
  const amountSent = (amount: string) => toIntentBody(form({ amount }), { leadVersion: 3 }).askingPrice?.amount;

  it("toIntentBody_amountIsANumber: separators and leading zeros give the same JSON number", () => {
    expect(amountSent("12.000.000")).toBe(12000000);
    expect(amountSent("0012000000")).toBe(12000000);
    expect(JSON.stringify(toIntentBody(form({ amount: "12.000.000" }), { leadVersion: 3 }))).toContain('"amount":12000000,');
  });

  it("toIntentBody_fifteenDigits_stayExact: the largest price the form takes loses no digit", () => {
    expect(amountSent("999.999.999.999.999")).toBe(999999999999999);
    expect(JSON.stringify(toIntentBody(form({ amount: "999.999.999.999.999" }), { leadVersion: 3 }))).toContain(
      '"amount":999999999999999,',
    );
  });

  it.each(["12,000,000", "12 000 000"])("toIntentBody_cleanGroups_sendTheSameAmount: %s goes out as 12000000 (SV-176)", (amount) => {
    expect(amountSent(amount)).toBe(12000000);
  });
});

describe("amountToSend (SV-269)", () => {
  it.each(["12,500", "12.500", "12 500", "12500", " 12.500 ", "0012500"])("amountToSend_wholeAmount_isWhatTheBodyCarries: %s", (amount) => {
    expect(amountToSend(form({ amount }))).toBe(12500);
    expect(toIntentBody(form({ amount }), { leadVersion: 3 }).askingPrice?.amount).toBe(12500);
  });

  it.each(["", "  ", "12,5", "0,500", "12a", "0", "1".repeat(16)])("amountToSend_notAnAmount_isNull: %j", (amount) => {
    expect(amountToSend(form({ amount }))).toBeNull();
  });

  it("amountToSend_noPriceUntilConfirmed_isNull", () => {
    expect(amountToSend(form({ amount: "12.500", noPrice: true }))).toBeNull();
  });

  it("amountToSend_requirementNotChosenYet_isTheAmount", () => {
    expect(amountToSend(form({ amount: "12.500", newIntent: "" }))).toBe(12500);
  });
});

describe("validateRequirement amount (SV-176)", () => {
  it.each(["12,5", "1.5", "1500.5", "0,5", "1,500.50", "1.500.50", "1000.000", "12.000,000"])(
    "validateRequirement_decimalsAreRefused: %s is not a whole amount",
    (amount) => {
      expect(validateRequirement(form({ amount }), ctx).amount).toBe("invalid");
    },
  );

  it.each(["0,500", "0.500", "000.500", "0,001", "012.000"])(
    "validateRequirement_firstGroupStartingWith0IsRefused: %s (0,500 may be a decimal; 012.000 goes with it)",
    (amount) => {
      expect(validateRequirement(form({ amount }), ctx).amount).toBe("invalid");
    },
  );

  it.each(["12.000.000", "12,000,000", "12 000 000", "1.500", "800000", "0012000000", " 12.000.000 "])(
    "validateRequirement_cleanGroupsPass: %s is a whole amount",
    (amount) => {
      expect(validateRequirement(form({ amount }), ctx).amount).toBeUndefined();
    },
  );
});

describe("validateRequirement (US-5, BR-10, A-14, A-25)", () => {
  it("accepts a complete form", () => {
    expect(validateRequirement(form(), ctx)).toEqual({});
  });

  it("asks for an offered intent", () => {
    expect(validateRequirement(form({ newIntent: "" }), ctx).newIntent).toBe("required");
    expect(validateRequirement(form({ newIntent: "LONG_TERM_RENT" }), ctx).newIntent).toBe("invalid");
    expect(validateRequirement(form({ newIntent: "SALE" }), ctx).newIntent).toBe("invalid");
  });

  it("asks for a price or No price until confirmed", () => {
    expect(validateRequirement(form({ amount: "" }), ctx).amount).toBe("required");
    expect(validateRequirement(form({ amount: "", noPrice: true }), ctx).amount).toBeUndefined();
    expect(validateRequirement(form({ amount: "0" }), ctx).amount).toBe("invalid");
    expect(validateRequirement(form({ amount: "12a" }), ctx).amount).toBe("invalid");
    expect(validateRequirement(form({ amount: "1".repeat(16) }), ctx).amount).toBe("invalid");
  });

  it("dates the owner's agreement from the lead's creation day to today", () => {
    expect(validateRequirement(form({ basisDate: "2026-10-26" }), ctx).basisDate).toBe("tooLate");
    expect(validateRequirement(form({ basisDate: "2026-10-19" }), ctx).basisDate).toBe("tooEarly");
    expect(validateRequirement(form({ basisDate: "2026-10-20" }), ctx).basisDate).toBeUndefined();
  });

  it("asks for reason and basis text without a phone number", () => {
    expect(validateRequirement(form({ reason: "" }), ctx).reason).toBe("required");
    expect(validateRequirement(form({ reason: "Call 0905 123 456" }), ctx).reason).toBe("phone");
    expect(validateRequirement(form({ basisText: "a".repeat(501) }), ctx).basisText).toBe("tooLong");
  });
});
