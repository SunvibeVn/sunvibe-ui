import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { previewView } from "../lib/preview-view";
import type { IntakePreview } from "../types";

import { inWorkspace } from "./intake-page.test-support";
import { PreviewDetails } from "./preview-details";

const preview: IntakePreview = {
  previewHash: "hash",
  owner: { state: "CONFIRMED", check: "DONE", accountAddressMasked: "o***@example.com" },
  property: { code: null, title: "12 Le Loi", assetType: "HOUSE", layout: "WHOLE", address: "12 Le Loi", ward: "Hai Chau" },
  units: [],
};
const show = (value: IntakePreview) => render(inWorkspace(<PreviewDetails view={previewView(value)} />));
/** Label and value of each fact, from the first. */
const facts = () => screen.getAllByRole("term").map((term) => [term.textContent, term.nextElementSibling?.textContent]);

describe("PreviewDetails of an account row", () => {
  it("previewDetails_account_wordsOfToday", () => {
    const { unmount } = show(preview);
    expect(facts()).toEqual([
      ["Owner", "Confirmed and checked"],
      ["Account", "o***@example.com"],
      ["Code", "Set at completion"],
      ["Title", "12 Le Loi"],
      ["Type", "House"],
      ["Layout", "The whole property"],
      ["Address", "12 Le Loi"],
      ["Ward", "Hai Chau"],
    ]);
    unmount();

    show({ ...preview, owner: {}, landlord: null });
    expect(facts().slice(0, 2)).toEqual([
      ["Owner", "Not confirmed"],
      ["Account", "Not recorded"],
    ]);
  });
});
