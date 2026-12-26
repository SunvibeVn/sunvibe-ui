import { screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { IntakeBlock } from "../types";

vi.mock("../services/landlord-api", () => ({ putLandlordEvidence: vi.fn(), getLandlord: vi.fn() }));

import { putLandlordEvidence } from "../services/landlord-api";

import { answered, hidePage, press, refused, renderStep, type } from "./intake-page.test-support";
import { LandlordStep } from "./landlord-step";

const block: IntakeBlock = { status: "DRAFT", version: 4, ownerPath: "PAPER", paperOwner: { state: "NONE" }, gate: { ready: true } };
const RECORDED: IntakeBlock = { ...block, status: "AWAITING_OWNER", version: 5, paperOwner: { state: "CHECK_REQUIRED" } };
const TYPED = { "Landlord's name": "Trần Thị Bình", "Landlord's phone": "0905 123 456", "Kind of paper": "SALE_CONTRACT", "Date on the paper": "2019-05-20", "File reference": "HS-2026-00012" };
const SUBMIT = "Record the evidence";

type Field = HTMLInputElement | HTMLSelectElement;
const field = (label: string) => screen.getByLabelText<Field>(new RegExp(`^${label}`));
const values = () => Object.fromEntries(Object.keys(TYPED).map((label) => [label, field(label).value]));
const errors = () => Object.fromEntries(
  Object.keys(TYPED).flatMap((label) => {
    if (field(label).getAttribute("aria-invalid") !== "true") return [];
    return [[label, document.getElementById(field(label).getAttribute("aria-describedby") ?? "")?.textContent]];
  }),
);
const fill = (change: Partial<typeof TYPED> = {}) => {
  for (const [label, value] of Object.entries({ ...TYPED, ...change })) type(field(label), value);
};
/** The form as its step holds it: the step owns what is typed. */
const open = () => renderStep(<LandlordStep mode="act" />, { block });

describe("LandlordEvidenceForm (paper owner PU-1)", () => {
  beforeEach(() => {
    vi.mocked(putLandlordEvidence).mockReset().mockResolvedValue(answered(RECORDED));
  });

  it("evidenceForm_fields_saysWhatIsNeverRecorded", () => {
    open();
    expect(values()).toEqual({ "Landlord's name": "", "Landlord's phone": "", "Kind of paper": "", "Date on the paper": "", "File reference": "" });
    expect([...(field("Kind of paper") as HTMLSelectElement).options].map((option) => option.textContent)).toEqual([
      "Choose a kind",
      "Ownership certificate",
      "Sale contract",
      "Authorization",
    ]);
    expect(screen.getByText("Don't write an identity number. Don't upload a photo of the paper. The paper itself goes into the company file.")).toBeTruthy();
    expect(document.getElementById(field("File reference").getAttribute("aria-describedby") ?? "")?.textContent).toContain("HS-2026-00012");
    expect(field("Date on the paper").getAttribute("type")).toBe("date");
  });

  it("evidenceForm_nameAndPhone_areNotOfferedByTheBrowser", () => {
    open();
    for (const label of Object.keys(TYPED)) expect([label, field(label).getAttribute("autocomplete")]).toEqual([label, "off"]);
  });

  it("evidenceForm_problems_sendNothingAndFocusTheFirst", async () => {
    open();
    fill({ "Landlord's phone": "12345", "File reference": "HS-26-12" });
    await press(SUBMIT);
    expect(errors()).toEqual({ "Landlord's phone": "Enter a Vietnamese phone number of 10 digits.", "File reference": "Use the form HS-2026-00012." });
    await waitFor(() => expect(document.activeElement).toBe(field("Landlord's phone")));
    expect(putLandlordEvidence).not.toHaveBeenCalled();
  });

  it("evidenceForm_valid_sendsOnceAndForgetsWhatWasTyped", async () => {
    const { calls } = open();
    fill();
    await press(SUBMIT);
    await waitFor(() => expect(calls.apply).toHaveBeenCalledWith(RECORDED));
    expect(vi.mocked(putLandlordEvidence).mock.calls).toEqual([
      ["L1", { fullName: "Trần Thị Bình", phone: "0905 123 456", documentType: "SALE_CONTRACT", documentDate: "2019-05-20", fileReference: "HS-2026-00012", expectedVersion: 4 }],
    ]);
    expect(new Set(Object.values(values()))).toEqual(new Set([""]));
    expect(calls.notify).toHaveBeenLastCalledWith({ key: "landlord.form.recorded" }, "success");
  });

  it("evidenceForm_phoneNotAccepted_standsAtThePhoneField", async () => {
    vi.mocked(putLandlordEvidence).mockResolvedValue(refused(400, "LANDLORD_CONTACT_NOT_ACCEPTED", "phone"));
    const { calls } = open();
    fill();
    await press(SUBMIT);
    await waitFor(() => expect(document.activeElement).toBe(field("Landlord's phone")));
    expect(errors()).toEqual({ "Landlord's phone": "This number can't be recorded as a landlord's." });
    // The field alone speaks: a sentence above it would say that the record was looked at.
    expect(screen.queryByRole("alert")).toBeNull();
    expect(values()).toEqual(TYPED);
    // Neither the reason nor the server's own words reach the Sale (PA-4).
    expect(document.body.textContent).not.toMatch(/staff|employee|colleague|server text/i);
    expect(calls.reload).not.toHaveBeenCalled();
  });

  it("evidenceForm_serverRefusesFields_eachAtItsField", async () => {
    vi.mocked(putLandlordEvidence).mockResolvedValue(refused(400, "VALIDATION_ERROR", "fullName", "phone", "documentType", "documentDate", "fileReference"));
    open();
    fill();
    await press(SUBMIT);
    await waitFor(() => expect(document.activeElement).toBe(field("Landlord's name")));
    expect(errors()).toEqual({
      "Landlord's name": "This can't be saved.",
      "Landlord's phone": "Enter a Vietnamese phone number of 10 digits.",
      "Kind of paper": "This can't be saved.",
      "Date on the paper": "This can't be saved.",
      "File reference": "Use the form HS-2026-00012.",
    });
  });

  it("evidenceForm_serverRefusesAnotherField_saysSoAboveTheForm", async () => {
    vi.mocked(putLandlordEvidence).mockResolvedValue(refused(400, "VALIDATION_ERROR", "expectedVersion"));
    open();
    fill();
    await press(SUBMIT);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect([errors(), values()]).toEqual([{}, TYPED]);
  });

  it("evidenceForm_limit_keepsTheText", async () => {
    vi.mocked(putLandlordEvidence).mockResolvedValue(refused(429, "LANDLORD_EVIDENCE_LIMIT"));
    const { calls } = open();
    fill();
    await press(SUBMIT);
    expect((await screen.findByRole("alert")).textContent).toContain("Too much evidence was recorded in a short time. Please wait and try again.");
    expect(values()).toEqual(TYPED);
    expect(calls.reload).not.toHaveBeenCalled();
  });

  it("evidenceForm_pageHidden_forgetsEverything", () => {
    open();
    fill();
    hidePage();
    expect(new Set(Object.values(values()))).toEqual(new Set([""]));
  });
});
