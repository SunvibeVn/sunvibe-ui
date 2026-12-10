import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import messages from "@/i18n/messages/vi.json";
import type { PublicApiResult } from "@/lib/api";

// The edge only: the browser call, so no request leaves the test.
vi.mock("../services/listing-report-api", () => ({ sendListingReport: vi.fn() }));

import { sendListingReport, type ListingReportAccepted } from "../services/listing-report-api";

import { ListingReportForm } from "./listing-report-form";

// The report form inside the dialog (listing-detail E07-S2 spec 3.1 to 3.3, 6.1; RP-1, RP-2): six native radios in BR-11's
// order, the description with its hint, one contact, the consent only with a contact, the problems under their fields.
const r = messages.ListingDetail.report;
const CODE = "TD-2222-2222";
const BRIEF_ORDER = [
  "Thông tin sai",
  "Căn đã cho thuê",
  "Nghi lừa đảo",
  "Có người đòi tiền",
  "Lộ thông tin riêng tư (ảnh hoặc nội dung)",
  "Lý do khác",
];

/** A promise with its resolver, to hold an answer until the test lets it go. */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

function renderForm(onDone = vi.fn()) {
  return render(
    <NextIntlClientProvider locale="vi" messages={messages} timeZone="Asia/Ho_Chi_Minh">
      <ListingReportForm code={CODE} onDone={onDone} />
    </NextIntlClientProvider>,
  );
}

const categoryGroup = () => screen.getByRole("group", { name: r.categoryLegend });
const radio = (name: string) => within(categoryGroup()).getByRole("radio", { name }) as HTMLInputElement;
const descriptionBox = () => screen.getByRole("textbox", { name: r.descriptionLabel }) as HTMLTextAreaElement;
const contactBox = () => screen.getByRole("textbox", { name: r.contactLabel }) as HTMLInputElement;
const consentBox = () => screen.queryByRole("checkbox", { name: r.consent }) as HTMLInputElement | null;
const submitButton = () => screen.getByRole("button", { name: r.submit }) as HTMLButtonElement;

/** The text of each id an element's aria-describedby names. */
const descriptions = (element: Element) =>
  (element.getAttribute("aria-describedby") ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent);

beforeEach(() => {
  vi.mocked(sendListingReport).mockReset();
});

describe("ListingReportForm", () => {
  it("listingReportForm_radios_sixInBriefOrderNoneChecked", () => {
    renderForm();

    const group = categoryGroup();
    expect(group.tagName).toBe("FIELDSET");
    expect(group.querySelector("legend")?.textContent).toBe(r.categoryLegend);
    const radios = within(group).getAllByRole("radio") as HTMLInputElement[];
    expect(radios.map((input) => input.closest("label")?.textContent)).toEqual(BRIEF_ORDER);
    expect(radios.map((input) => input.name)).toEqual(Array(6).fill("category"));
    expect(radios.map((input) => input.type)).toEqual(Array(6).fill("radio"));
    expect(radios.filter((input) => input.checked)).toEqual([]);

    fireEvent.click(radio("Nghi lừa đảo"));
    fireEvent.click(radio("Lý do khác"));
    expect(radios.filter((input) => input.checked).map((input) => input.value)).toEqual(["OTHER"]);
  });

  it("listingReportForm_hint_underDescription", () => {
    renderForm();

    expect(descriptions(descriptionBox())).toEqual([r.descriptionHint]);
    expect(descriptions(contactBox())).toEqual([r.contactHint]);
  });

  it("listingReportForm_consent_onlyWithContact", () => {
    renderForm();
    expect(consentBox()).toBeNull();
    expect(screen.queryByText(r.consent)).toBeNull();

    fireEvent.change(contactBox(), { target: { value: "0905 123 456" } });
    const box = consentBox();
    expect(box).not.toBeNull();
    expect(box?.name).toBe("consent");
    expect(box?.checked).toBe(false);
    expect(box?.className.split(/\s+/)).toEqual(expect.arrayContaining(["accent-primary", "focus-visible:outline-focus"]));

    fireEvent.change(contactBox(), { target: { value: "" } });
    expect(consentBox()).toBeNull();
    expect(screen.queryByText(r.consent)).toBeNull();
  });

  it("listingReportForm_errors_underTheirFields", async () => {
    renderForm();

    fireEvent.click(submitButton());
    expect(await screen.findByText(r.errors.category)).toBeTruthy();
    expect(descriptions(categoryGroup())).toEqual([r.errors.category]);

    fireEvent.click(radio("Lý do khác"));
    fireEvent.change(descriptionBox(), { target: { value: "ngắn" } });
    fireEvent.change(contactBox(), { target: { value: "0905 123 456" } });
    fireEvent.click(submitButton());

    expect(await screen.findByText(r.errors.consent)).toBeTruthy();
    expect(descriptions(consentBox() as HTMLInputElement)).toEqual([r.errors.consent]);
    expect(descriptions(descriptionBox())).toEqual([r.errors.descriptionShort]);
    expect(descriptionBox().getAttribute("aria-invalid")).toBe("true");
    expect(screen.queryByText(r.errors.category)).toBeNull();
    // What was typed stays.
    expect(radio("Lý do khác").checked).toBe(true);
    expect(descriptionBox().value).toBe("ngắn");
    expect(contactBox().value).toBe("0905 123 456");
    expect(sendListingReport).not.toHaveBeenCalled();
  });

  it("listingReportForm_pending_submitDisabled", async () => {
    const answer = deferred<PublicApiResult<ListingReportAccepted>>();
    vi.mocked(sendListingReport).mockReturnValueOnce(answer.promise);
    renderForm();

    fireEvent.click(radio("Căn đã cho thuê"));
    fireEvent.click(submitButton());

    await waitFor(() => expect(sendListingReport).toHaveBeenCalledTimes(1));
    expect(vi.mocked(sendListingReport).mock.calls[0]?.[0]).toEqual({ listingCode: CODE, category: "ALREADY_RENTED" });
    await waitFor(() => expect(submitButton().disabled).toBe(true));
    fireEvent.click(submitButton());
    expect(sendListingReport).toHaveBeenCalledTimes(1);

    // The action ends, so that no transition stays open: the notice replaces the form.
    answer.resolve({ ok: true, status: 202, data: { companyChannel: null }, replayed: false });
    expect(await screen.findByText(r.notice.received)).toBeTruthy();
    expect(screen.queryByRole("button", { name: r.submit })).toBeNull();
  });

  it("listingReportForm_rateLimited_messageUnderFormValuesKept", async () => {
    vi.mocked(sendListingReport).mockResolvedValueOnce({ ok: false, kind: "http", status: 429, code: "RATE_LIMITED", fieldErrors: [] });
    renderForm();

    fireEvent.click(radio("Nghi lừa đảo"));
    fireEvent.change(descriptionBox(), { target: { value: "Đòi chuyển cọc trước" } });
    fireEvent.click(submitButton());

    expect(await screen.findByText(r.errors.rateLimited)).toBeTruthy();
    expect(radio("Nghi lừa đảo").checked).toBe(true);
    expect(descriptionBox().value).toBe("Đòi chuyển cọc trước");
    expect(submitButton().disabled).toBe(false);
  });

  it("listingReportForm_accepted_noticeThenDone", async () => {
    vi.mocked(sendListingReport).mockResolvedValueOnce({ ok: true, status: 202, data: { companyChannel: "1900 0000" }, replayed: false });
    const onDone = vi.fn();
    renderForm(onDone);

    fireEvent.click(radio("Có người đòi tiền"));
    fireEvent.click(submitButton());

    expect(await screen.findByText(r.notice.received)).toBeTruthy();
    expect(screen.getByText("Cần gấp, gọi Sunvibe: 1900 0000.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: r.notice.close }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
