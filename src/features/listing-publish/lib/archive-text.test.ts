import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import en from "@/i18n/messages/en.json";

import { archiveGroupKey, PERSON_ARCHIVE_GROUPS } from "./archive-text";

const t = createTranslator({ locale: "en", messages: en, namespace: "ListingPublish" });

describe("archive texts (listing-publish E06-S9, spec section 6, E06S9-D3, E06S9-P11)", () => {
  it("archiveText_everyGroup_labelInEnJson: each of the five groups has its own English label, worded as E06S9-P11 says", () => {
    expect(["UNIT_LET", "CREATED_IN_ERROR", "ADVERTISING_ENDED", "OTHER", "AGREEMENT_ENDED"].map((code) => t(archiveGroupKey(code)))).toEqual([
      "The unit is let",
      "Created in error or a duplicate",
      "Sunvibe stopped advertising the unit",
      "Other",
      "The agreement ended",
    ]);
  });

  it("archiveText_personGroups_fourInOrder: a person chooses among the four groups of the request, never the system's", () => {
    expect(PERSON_ARCHIVE_GROUPS).toEqual(["UNIT_LET", "CREATED_IN_ERROR", "ADVERTISING_ENDED", "OTHER"]);
  });

  it("archiveText_unknownGroup_fallback: a group this UI does not know reads the fallback text, never the code; an inherited name is not a code", () => {
    for (const code of ["SOMETHING_NEW", "toString", "__proto__", ""]) {
      expect(archiveGroupKey(code)).toBe("stops.unknown");
    }
    expect(t(archiveGroupKey("SOMETHING_NEW"))).toBe("Something this page does not know yet");
  });
});
