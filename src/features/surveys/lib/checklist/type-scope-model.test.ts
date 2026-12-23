import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import type { OwnerLeadsKey } from "@/features/lead-shared";
import en from "@/i18n/messages/en.json";

import { emptyContent, plain, viewOf } from "./fixtures.test-support";
import { previewModel } from "./preview-model";
import { typeScopeWarning } from "./type-scope-model";

const translator = createTranslator({ locale: "en", messages: en, namespace: "OwnerLeads" });
const t = (key: OwnerLeadsKey, values?: Record<string, string | number>) => translator(key, values);

type Type = Parameters<typeof typeScopeWarning>[0];
const type = (value: string): Type => plain("VALUE", value) as Type;
const NO_TYPE = { ...plain("NOT_APPLICABLE"), naReason: "A boat" } as Type;

// The table is the server's AssetLayoutRule (property-create US-4 AC-1, intake D5-13), pair by pair.
describe("typeScopeWarning (SV-116)", () => {
  it.each(["HOUSE", "VILLA", "APARTMENT", "CONDOTEL"])("%s is taken as the whole property only", (code) => {
    expect(typeScopeWarning(type(code), "WHOLE", t)).toBeNull();
    expect(typeScopeWarning(type(code), "PARTS", t)).toMatch(/only as the whole property\. It will refuse this survey even after it passes\.$/);
  });

  it("a whole building is taken as separate parts only", () => {
    expect(typeScopeWarning(type("WHOLE_BUILDING"), "PARTS", t)).toBeNull();
    expect(typeScopeWarning(type("WHOLE_BUILDING"), "WHOLE", t)).toBe(
      "Whole building: the inventory intake takes this type only as separate parts. It will refuse this survey even after it passes.",
    );
  });

  it("a homestay is taken both ways", () => {
    expect(typeScopeWarning(type("HOMESTAY"), "WHOLE", t)).toBeNull();
    expect(typeScopeWarning(type("HOMESTAY"), "PARTS", t)).toBeNull();
  });

  it("a type recorded as not applicable is refused with either scope", () => {
    for (const scope of ["WHOLE", "PARTS"] as const) {
      expect(typeScopeWarning(NO_TYPE, scope, t)).toMatch(/^Without a property type the inventory intake will refuse this survey even after it passes\.$/);
    }
  });

  it("says nothing while either answer is still open, or for a type this page does not know", () => {
    expect(typeScopeWarning(type("HOUSE"), null, t)).toBeNull();
    expect(typeScopeWarning(NO_TYPE, null, t)).toBeNull();
    expect(typeScopeWarning(plain() as Type, "PARTS", t)).toBeNull();
    expect(typeScopeWarning(undefined, "PARTS", t)).toBeNull();
    expect(typeScopeWarning(type("CASTLE"), "PARTS", t)).toBeNull();
  });
});

describe("previewModel: the pair the intake refuses (SV-116)", () => {
  const warningsOf = (code: string) => {
    const content = emptyContent("PARTS");
    content.identification.propertyType = plain("VALUE", code) as never;
    const readiness = { submissionAvailable: true, missing: [], unconfirmedTerms: [], warnings: [{ type: "OPEN_IMPORTANT_HAZARD" }] };
    return previewModel(viewOf(content, 1, { readiness } as never), t).warnings;
  };

  it("stands with the server's warnings: in the preview, the submit dialog and the review", () => {
    expect(warningsOf("HOMESTAY")).toEqual(["Important or unclassified risk not seen resolved"]);
    expect(warningsOf("HOUSE")).toEqual([
      "Important or unclassified risk not seen resolved",
      "House: the inventory intake takes this type only as the whole property. It will refuse this survey even after it passes.",
    ]);
  });
});
