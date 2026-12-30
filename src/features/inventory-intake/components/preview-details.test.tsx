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

describe("PreviewDetails of a landlord's paper", () => {
  it("previewDetails_paper_nameDocumentAndDate", () => {
    const landlord = { fullName: "Trần Thị Bình", documentType: "SALE_CONTRACT", documentDate: "2019-05-20", state: "CHECKED" } as const;
    // The API sends no phone here (PU-7); one that came all the same is not shown.
    const { container } = show({ ...preview, owner: null, landlord: { ...landlord, phone: "0905123456" } as never });
    expect(facts().slice(0, 5)).toEqual([
      ["Landlord", "Trần Thị Bình"],
      ["Paper", "Paper checked"],
      ["Document", "Sale contract"],
      ["Date on the document", "20/05/2019"],
      ["Code", "Set at completion"],
    ]);
    expect(container.textContent).not.toMatch(/0905|Account|Owner|verif/i);
  });
});

describe("PreviewDetails of a paused property", () => {
  it("previewDetails_landlordPaused_saysSoInPlaceOfTheCheck", () => {
    const landlord = { fullName: "Trần Thị Bình", documentType: "SALE_CONTRACT", documentDate: "2019-05-20", state: "PROPERTY_PAUSED" } as const;
    const { container } = show({ ...preview, owner: null, landlord });
    expect(facts()[1]).toEqual(["Paper", "This property is paused. It can't be completed now."]);
    expect(container.textContent).not.toMatch(/Paper checked|withdr/i);
  });
});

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
