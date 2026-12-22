import { describe, expect, it } from "vitest";

import { CHECKLIST_GROUP_PATHS, type ChecklistInput } from "../../types";
import { emptyContent, P1, P2, plain, sourced } from "./fixtures.test-support";
import { FULL_INPUT, fullContent } from "./full-checklist.test-support";
import { type GroupContext, inputOfContent, toGroupInput, unitsOfInput } from "./group-input";

// What every group sends, value for value (SV-259): each unit has a value of its own, so a unit under another name, one
// that is missing and one the server does not know all show.

const PARTS: GroupContext = { spaces: [P1, P2], scope: "PARTS" };
const WHOLE: GroupContext = { spaces: [P1], scope: "WHOLE" };
const NO_OVERRIDES = { electricity: null, water: null, internet: null, parking: null, serviceFee: null };

/** The body of a group nothing is recorded in, for the spaces of `ctx`. */
function nothingRecorded({ spaces, scope }: GroupContext) {
  const parts = scope === "PARTS";
  return {
    identification: {
      observedAddress: sourced(),
      differenceNote: null,
      propertyType: plain(),
      fit: plain(),
      rentalScope: null,
      spaces: [],
      otherPartsNote: null,
      generalNote: null,
    },
    parts: {
      accessRoute: plain(),
      sharedAreas: plain(),
      totalFloors: sourced(),
      spaces: spaces.map((spaceId) => ({ spaceId, floor: plain(), privateAreas: plain(), actualAccess: plain() })),
    },
    dimensions: {
      spaces: spaces.map((spaceId) => ({
        spaceId,
        area: sourced(),
        bedrooms: sourced(),
        privateBathrooms: sourced(),
        sharedBathroomUse: sourced(),
        layoutNote: null,
      })),
    },
    condition: {
      sharedKitchen: parts ? plain() : null,
      sharedBathroom: parts ? plain() : null,
      spaces: spaces.map((spaceId) => ({
        spaceId,
        occupancy: plain(),
        expectedVacantFrom: sourced(),
        availableFrom: sourced(),
        mainSpace: plain(),
        kitchen: plain(),
        bathroom: plain(),
      })),
    },
    safety: { egress: plain(), accessRestrictions: plain(), hazards: plain() },
    amenities: { sharedItems: [], spaces: spaces.map((spaceId) => ({ spaceId, furnishing: sourced(), items: [] })), otherItems: [] },
    terms: {
      common: {
        electricity: sourced(),
        water: sourced(),
        internet: sourced(),
        parking: sourced(),
        serviceFee: sourced(),
        otherFees: sourced(),
        houseRules: sourced(),
        pets: sourced(),
        handoverMaintenance: sourced(),
      },
      spaces: spaces.map((spaceId) => ({
        spaceId,
        monthlyRent: sourced(),
        deposit: sourced(),
        paymentPeriodMonths: sourced(),
        minimumTermMonths: sourced(),
        chargeOverrides: parts ? NO_OVERRIDES : null,
        spaceFees: null,
      })),
    },
  };
}

/** What a WHOLE rental of P1 sends of the same content: one space, and none of the units only PARTS has. */
function fullWhole(): ChecklistInput {
  const first = <T>(list: T[]) => list.slice(0, 1);
  const { identification, parts, dimensions, condition, safety, amenities, terms } = FULL_INPUT;
  return {
    identification,
    parts: { ...parts, spaces: first(parts.spaces) },
    dimensions: { spaces: first(dimensions.spaces) },
    condition: { sharedKitchen: null, sharedBathroom: null, spaces: first(condition.spaces) },
    safety,
    amenities: { ...amenities, spaces: first(amenities.spaces), otherItems: [] },
    terms: { ...terms, spaces: first(terms.spaces).map((space) => ({ ...space, chargeOverrides: null, spaceFees: null })) },
  };
}

describe.each(CHECKLIST_GROUP_PATHS)("the body of %s, value for value (SV-259)", (group) => {
  it("groupBody_everyUnitRecorded_sendsEachValueUnderItsName", () => {
    expect(inputOfContent(group, fullContent()[group], PARTS)).toStrictEqual(FULL_INPUT[group]);
  });

  it("groupBody_wholeScope_sendsOneSpaceAndNoPartsUnit", () => {
    expect(inputOfContent(group, fullContent()[group], WHOLE)).toStrictEqual(fullWhole()[group]);
  });

  it.each([PARTS, WHOLE])("groupBody_nothingStored_sendsEveryKeyAsUnknown ($scope)", (ctx) => {
    expect(inputOfContent(group, undefined, ctx)).toStrictEqual(nothingRecorded(ctx)[group]);
  });

  it("groupBody_everyUnitEdited_sendsTheEdits", () => {
    const edits = Object.fromEntries(unitsOfInput(group, FULL_INPUT[group]));
    expect(toGroupInput(group, emptyContent("PARTS")[group], edits, PARTS)).toStrictEqual(FULL_INPUT[group]);
  });
});

describe("the owner's form in a rental by parts (A-18)", () => {
  it.each([
    ["monthlyRent", "terms"],
    ["availableFrom", "condition"],
  ] as const)("groupBody_%sFromTheOwnersForm_isSentForTheWholePropertyOnly", (field, group) => {
    const content = fullContent();
    for (const space of [...(content.terms.spaces ?? []), ...(content.condition.spaces ?? [])]) {
      Object.assign((space as Record<string, object>)[field] ?? {}, { source: "OWNER_FORM" });
    }
    const sent = (ctx: GroupContext) => {
      const [space] = inputOfContent(group, content[group], ctx).spaces;
      return (space as Record<string, unknown>)[field];
    };
    const [expected] = FULL_INPUT[group].spaces;
    expect(sent(WHOLE)).toStrictEqual({ ...(expected as unknown as Record<string, object>)[field], source: "OWNER_FORM" });
    expect(sent(PARTS)).toStrictEqual(sourced());
  });
});
