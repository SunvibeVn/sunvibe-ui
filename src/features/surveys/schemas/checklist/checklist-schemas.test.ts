import { describe, expect, it } from "vitest";

import { emptyContent, P1, P2, plain, sourced } from "../../lib/checklist/fixtures.test-support";
import { toGroupInput } from "../../lib/checklist/group-input";
import { unitKey } from "../../lib/checklist/units";

import { checkCorrection, checkGroupInput, spaceCodeSchema } from ".";

const CTX = { spaces: [P1, P2], scope: "PARTS" as const };
const RULES = { today: "2026-10-24", arrivalDate: "2026-10-23", viewerUserId: "me" };
const first = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
  result.success ? null : result.error?.issues[0].message;

function problems(group: Parameters<typeof toGroupInput>[0], edits: Record<string, unknown>) {
  const content = emptyContent("PARTS");
  return checkGroupInput(group, toGroupInput(group, content[group] as never, edits, CTX) as never, RULES);
}

describe("spaceCodeSchema (spec 4.6, Review Focus 5)", () => {
  it("spaceCodeSchema_plainCharacters_asBefore", () => {
    expect(first(spaceCodeSchema.safeParse("P101"))).toBeNull();
    expect(first(spaceCodeSchema.safeParse("A-1 ./_"))).toBeNull();
    expect(first(spaceCodeSchema.safeParse(""))).toBe("required");
    expect(first(spaceCodeSchema.safeParse("x".repeat(21)))).toBe("tooLong");
  });

  // SV-248: a Sale types what stands on the door.
  it("spaceCodeSchema_vietnameseLetters_accepted", () => {
    const vowels = "àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ";
    for (const code of ["Phòng 101", "Tầng trệt", "PHÒNG ĐÔI", ...vowels, ...vowels.toUpperCase()]) {
      expect(first(spaceCodeSchema.safeParse(code)), code).toBeNull();
      expect(first(spaceCodeSchema.safeParse(code.normalize("NFD"))), `${code} in NFD`).toBeNull();
    }
  });

  // 67 plain characters and the 134 marked letters of the alphabet: the set the server accepts, no more.
  it("spaceCodeSchema_everyCharacterOfTheBasicPlane_onlyTheSetPasses", () => {
    let accepted = 0;
    for (let point = 0; point <= 0xffff; point++) {
      const char = String.fromCharCode(point);
      if (char.normalize("NFC") === char && spaceCodeSchema.safeParse(`P${char}1`).success) accepted++;
    }
    expect(accepted).toBe(67 + 134);
  });

  it("spaceCodeSchema_phoneNumber_refusedAsTheServerDoes", () => {
    expect(first(spaceCodeSchema.safeParse("Phòng 0905123456"))).toBe("codePhone");
    expect(first(spaceCodeSchema.safeParse("0905123456"))).toBe("codePhone");
  });

  it("spaceCodeSchema_length_isCountedAfterNfc", () => {
    expect(first(spaceCodeSchema.safeParse("ệ".repeat(20).normalize("NFD")))).toBeNull();
    expect(first(spaceCodeSchema.safeParse("ệ".repeat(21)))).toBe("tooLong");
  });

  // Look-alikes of other scripts, letters no Vietnamese word has, loose marks and characters nobody sees.
  it.each([
    "\u0410101", "\u0391101", "\uFF21101", "\uFB01", "\u2167", "\u0131", "\u017F", "\u00E7", "\u00F1", "\u00FC", "\u00F0", "\u00DF",
    "b\u0301", "\u1EC7\u0301", "\u0301", "P\u0661", "P\uFF11", "P\u200B1", "P\u200D1", "P\u00AD1", "\u202EP1", "P\u20661", "P\u00A01",
    "P\t1", "P\n1", "P\u{1F3E0}1", "P@1", "P,1", "P\\1",
  ])("spaceCodeSchema_anyOtherCharacter_refused: %j", (code) => {
    expect(first(spaceCodeSchema.safeParse(code))).toBe("codeChars");
  });
});

describe("checkGroupInput (spec 4.6 limits, A-11 phone rule; paths as the server's)", () => {
  it("is empty for an empty draft", () => {
    for (const group of ["identification", "parts", "dimensions", "condition", "safety", "amenities", "terms"] as const) {
      expect(problems(group, {}), group).toEqual({});
    }
  });

  it("checks the spaces of G1: code characters, duplicates ignoring case, location, phone", () => {
    expect(
      problems("identification", {
        [unitKey.space(P1)]: { spaceId: P1, code: "Phòng #1", location: "Floor 1", description: null },
        [unitKey.space(P2)]: { spaceId: P2, code: "p1", location: "", description: "call 0905 123 456" },
      }),
    ).toEqual({
      "content.spaces.0.code": "codeChars",
      "content.spaces.1.location": "required",
      "content.spaces.1.description": "phone",
    });
    expect(
      problems("identification", {
        [unitKey.space(P1)]: { spaceId: P1, code: "A1", location: "x", description: null },
        [unitKey.space(P2)]: { spaceId: P2, code: "a1", location: "y", description: null },
      }),
    ).toEqual({ "content.spaces.1.code": "duplicate" });
    expect(
      problems("identification", {
        [unitKey.space(P1)]: { spaceId: P1, code: "Phòng Đôi", location: "x", description: null },
        [unitKey.space(P2)]: { spaceId: P2, code: "PHÒNG ĐÔI".normalize("NFD"), location: "y", description: null },
      }),
    ).toEqual({ "content.spaces.1.code": "duplicate" });
  });

  it("keeps two codes that differ only in a mark apart (SV-248)", () => {
    expect(
      problems("identification", {
        [unitKey.space(P1)]: { spaceId: P1, code: "Tầng trên", location: "x", description: null },
        [unitKey.space(P2)]: { spaceId: P2, code: "Tang tren", location: "y", description: null },
      }),
    ).toEqual({});
  });

  it("takes a date and a parcel number in the texts of a space (SV-445 is about its code only)", () => {
    expect(
      problems("identification", {
        [unitKey.space(P1)]: { spaceId: P1, code: "P1", location: "Parcel 01/2026/0101", description: "Seen 01/02/2026 101 m from the gate" },
      }),
    ).toEqual({});
  });

  it("refuses a phone number in a note and over-long text", () => {
    expect(problems("identification", { "identification/generalNote": "Owner 0905 123 456" })).toEqual({ "content.generalNote": "phone" });
    expect(problems("parts", { "parts/accessRoute": plain("VALUE", "x".repeat(1001)) })).toEqual({ "content.accessRoute.value": "tooLong" });
    expect(problems("dimensions", { [unitKey.spaceField("dimensions", P1, "layoutNote")]: "y".repeat(1001) })).toEqual({
      "content.spaces.0.layoutNote": "tooLong",
    });
  });

  it("asks for the value, the source and the reason a state needs", () => {
    expect(problems("parts", { "parts/accessRoute": plain("VALUE", "") })).toEqual({ "content.accessRoute.value": "required" });
    expect(problems("parts", { "parts/sharedAreas": { state: "NOT_APPLICABLE", value: null, naReason: "" } })).toEqual({
      "content.sharedAreas.naReason": "required",
    });
    expect(problems("dimensions", { [unitKey.spaceField("dimensions", P1, "area")]: sourced("VALUE", 30, null) })).toEqual({
      "content.spaces.0.area.source": "required",
    });
    expect(
      problems("dimensions", { [unitKey.spaceField("dimensions", P1, "bedrooms")]: sourced("VALUE", 2, "OWNER_STATED") }),
    ).toEqual({
      "content.spaces.0.bedrooms.confirmedOn": "required",
      "content.spaces.0.bedrooms.receivedByUserId": "required",
    });
  });

  it("checks owner-stated dates against today and the 2000 floor (A-7)", () => {
    const stated = (on: string) =>
      sourced("VALUE", 2, "OWNER_STATED", { confirmedOn: on, receivedByUserId: "me" });
    const key = unitKey.spaceField("dimensions", P1, "bedrooms");
    expect(problems("dimensions", { [key]: stated("2026-10-25") })).toEqual({ "content.spaces.0.bedrooms.confirmedOn": "tooLate" });
    expect(problems("dimensions", { [key]: stated("1999-12-31") })).toEqual({ "content.spaces.0.bedrooms.confirmedOn": "tooEarly" });
    expect(problems("dimensions", { [key]: stated("2010-01-01") })).toEqual({});
  });

  it("asks how it reached you when the receiver is someone else, and refuses it otherwise (A-18)", () => {
    const key = unitKey.spaceField("dimensions", P1, "bedrooms");
    expect(
      problems("dimensions", { [key]: sourced("VALUE", 2, "OWNER_STATED", { confirmedOn: "2026-10-20", receivedByUserId: "other" }) }),
    ).toEqual({ "content.spaces.0.bedrooms.relayBasis": "required" });
    expect(
      problems("dimensions", {
        [key]: sourced("VALUE", 2, "OWNER_STATED", { confirmedOn: "2026-10-20", receivedByUserId: "me", relayBasis: "x" }),
      }),
    ).toEqual({ "content.spaces.0.bedrooms.relayBasis": "notAllowed" });
  });

  it("checks number ranges and the area's one decimal", () => {
    expect(problems("dimensions", { [unitKey.spaceField("dimensions", P1, "area")]: sourced("VALUE", 30.25, "MEASURED") })).toEqual({
      "content.spaces.0.area.value": "invalid",
    });
    expect(problems("dimensions", { [unitKey.spaceField("dimensions", P1, "area")]: sourced("VALUE", 0, "MEASURED") })).toEqual({
      "content.spaces.0.area.value": "invalid",
    });
    expect(problems("dimensions", { [unitKey.spaceField("dimensions", P1, "bedrooms")]: sourced("VALUE", 51, "OBSERVED_ON_SITE") })).toEqual({
      "content.spaces.0.bedrooms.value": "invalid",
    });
    expect(problems("parts", { "parts/totalFloors": sourced("VALUE", 0, "OBSERVED_ON_SITE") })).toEqual({ "content.totalFloors.value": "invalid" });
  });

  // survey-checklist SV-247 pin: a number cell whose text did not read holds no value, and the save is refused.
  it("numberCell_textNotRead_saveRefused", () => {
    expect(problems("dimensions", { [unitKey.spaceField("dimensions", P1, "area")]: sourced("VALUE", null, "MEASURED") })).toEqual({
      "content.spaces.0.area.value": "required",
    });
    expect(
      problems("terms", {
        [unitKey.spaceField("terms", P1, "monthlyRent")]: sourced("VALUE", { amount: null, currency: "VND", unit: "MONTH" }, "OBSERVED_ON_SITE"),
      }),
    ).toEqual({ "content.spaces.0.monthlyRent.value.amount": "invalid" });
    expect(
      problems("terms", {
        [unitKey.spaceField("terms", P1, "deposit")]: sourced("VALUE", { basis: "AMOUNT", months: null, amount: null }, "OBSERVED_ON_SITE"),
      }),
    ).toEqual({ "content.spaces.0.deposit.value.amount": "required" });
  });

  it("checks the area checks of G4 (BR-17)", () => {
    const key = unitKey.spaceField("condition", P1, "kitchen");
    expect(
      problems("condition", { [key]: plain("VALUE", { result: "NOT_ENTERED", noneObserved: null, note: null, notEnteredReason: "" }) }),
    ).toEqual({ "content.spaces.0.kitchen.value.notEnteredReason": "required" });
    expect(
      problems("condition", { [key]: plain("VALUE", { result: "INSPECTED", noneObserved: false, note: "", notEnteredReason: null }) }),
    ).toEqual({ "content.spaces.0.kitchen.value.note": "required" });
    expect(
      problems("condition", { [key]: plain("VALUE", { result: "INSPECTED", noneObserved: null, note: null, notEnteredReason: null }) }),
    ).toEqual({ "content.spaces.0.kitchen.value.noneObserved": "required" });
  });

  it("checks the money of G8 (D-1)", () => {
    const rentKey = unitKey.spaceField("terms", P1, "monthlyRent");
    expect(problems("terms", { [rentKey]: sourced("VALUE", { amount: 0, currency: "VND", unit: "MONTH" }, "OBSERVED_ON_SITE") })).toEqual({
      "content.spaces.0.monthlyRent.value.amount": "invalid",
    });
    expect(
      problems("terms", {
        "terms/common/electricity": sourced("VALUE", { basis: "AMOUNT", amount: { amount: 3500, currency: "VND" }, chargeUnit: null, note: null }, "OBSERVED_ON_SITE"),
      }),
    ).toEqual({ "content.common.electricity.value.chargeUnit": "required" });
    expect(
      problems("terms", { [unitKey.spaceField("terms", P1, "deposit")]: sourced("VALUE", { basis: "MONTHS", months: 13, amount: null }, "OBSERVED_ON_SITE") }),
    ).toEqual({ "content.spaces.0.deposit.value.months": "invalid" });
  });

  it("charge_blankLineChosen_isNoAnswer_inTheCommonTermAndASpaces (SV-455)", () => {
    const charge = (basis: string | null) => sourced("VALUE", { basis, amount: null, chargeUnit: null, note: "with water" }, "OBSERVED_ON_SITE");
    const [common, override] = [unitKey.commonTerm("electricity"), unitKey.override(P1, "water")];
    expect(problems("terms", { [common]: charge(null), [override]: charge(null) })).toEqual({
      "content.common.electricity.value.basis": "required",
      "content.spaces.0.chargeOverrides.water.value.basis": "required",
    });
    for (const basis of ["INCLUDED", "PROVIDER_TARIFF", "NOT_OFFERED"]) {
      expect(problems("terms", { [common]: charge(basis), [override]: charge(basis) })).toEqual({});
    }
  });

  it("checks a hazard's description, status note and owner report", () => {
    const hazard = {
      hazardId: "H1",
      spaceId: null,
      previous: null,
      description: "",
      severity: "IMPORTANT",
      status: "OWNER_REPORTED_FIXED",
      statusNote: null,
      ownerReportedOn: null,
      receivedByUserId: null,
      relayBasis: null,
    };
    expect(problems("safety", { [unitKey.hazard("H1")]: hazard })).toEqual({
      "content.hazards.value.0.description": "required",
      "content.hazards.value.0.statusNote": "required",
      "content.hazards.value.0.ownerReportedOn": "required",
      "content.hazards.value.0.receivedByUserId": "required",
    });
  });
});

describe("checkCorrection (BR-22: reason, date and basis)", () => {
  it("needs a reason and a basis dated from the visit to today", () => {
    expect(checkCorrection({ reason: "", basis: { confirmedOn: "", text: "" } }, RULES)).toEqual({
      reason: "required",
      "basis.confirmedOn": "required",
      "basis.text": "required",
    });
    expect(checkCorrection({ reason: "Remeasured", basis: { confirmedOn: "2026-10-22", text: "x" } }, RULES)).toEqual({
      "basis.confirmedOn": "tooEarly",
    });
    expect(checkCorrection({ reason: "Remeasured", basis: { confirmedOn: "2026-10-24", text: "Owner call" } }, RULES)).toEqual({});
  });
});

describe("checkGroupInput: receiver and relay only on statements the save creates or changes (A-18, review finding 1)", () => {
  const key = unitKey.spaceField("terms", P1, "monthlyRent");
  const rent = { amount: 5_000_000, currency: "VND", unit: "MONTH" };
  const body = (unit: unknown) =>
    toGroupInput("terms", emptyContent("PARTS").terms, { [key]: unit, "terms/common/houseRules": sourced("VALUE", "No smoking", "OBSERVED_ON_SITE") }, CTX);

  it("lets the new holder save a group whose earlier statement (heard by its author, no relay) is unchanged", () => {
    const stored = sourced("VALUE", rent, "OWNER_STATED", { confirmedOn: "2026-10-20", receivedByUserId: "previous" });
    const unchanged = new Set(["content.spaces.0.monthlyRent"]);
    expect(checkGroupInput("terms", body(stored) as never, { ...RULES, unchangedPaths: unchanged })).toEqual({});
  });

  it("lets it save when an unchanged statement heard by the new holder keeps its relay", () => {
    const stored = sourced("VALUE", rent, "OWNER_STATED", { confirmedOn: "2026-10-20", receivedByUserId: "me", relayBasis: "Call note" });
    expect(checkGroupInput("terms", body(stored) as never, { ...RULES, unchangedPaths: new Set(["content.spaces.0.monthlyRent"]) })).toEqual({});
  });

  it("still checks a statement the save changes", () => {
    const changed = sourced("VALUE", rent, "OWNER_STATED", { confirmedOn: "2026-10-20", receivedByUserId: "previous" });
    expect(checkGroupInput("terms", body(changed) as never, { ...RULES, unchangedPaths: new Set() })).toEqual({
      "content.spaces.0.monthlyRent.relayBasis": "required",
    });
  });
});
