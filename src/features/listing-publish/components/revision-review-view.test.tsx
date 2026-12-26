import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import type {
  ListingLiveDifference,
  ListingPhotoItem,
  ListingRevisionDetail,
  ListingRevisionPhotos,
  ListingRevisionReview,
  ListingTerms,
} from "../types";

// Pinned before listing-publish E06-S8 (spec 8.2); E06-S8 adds the "Open the listing" case (SU-7).
// Pinned before listing-publish E06-S9 (spec section 8.2); only its section 8.3 edits change it.

// The edges only: the review calls and the revision read, so no request leaves the test.
vi.mock("../services/review-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/review-api")>()),
  getListingRevisionReview: vi.fn(),
  decideListingRevision: vi.fn(),
  openListingUnitLocation: vi.fn(),
}));
vi.mock("../services/revision-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/revision-api")>()),
  getListingRevision: vi.fn(),
}));
// The live difference read of "Changes from the live revision" (E06-S6), which never settles here: the section stays loading.
vi.mock("../services/publication-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/publication-api")>()),
  getListingRevisionLiveDifference: vi.fn(() => new Promise<never>(() => undefined)),
}));
// The archive read (E06-S9), which this page does not make; any call never settles here.
vi.mock("../services/archive-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/archive-api")>()),
  getListingArchive: vi.fn(() => new Promise<never>(() => undefined)),
}));
// The marks and earlier-listings reads of "Takedown mark" and "Earlier listings and takedowns" (E06-S9), which never
// settle here: the sections stay loading and the decision form has no mark.
vi.mock("../services/takedown-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/takedown-api")>()),
  getListingTakedownMarks: vi.fn(() => new Promise<never>(() => undefined)),
  getListingEarlierListings: vi.fn(() => new Promise<never>(() => undefined)),
}));
// The photo list of the revision (E06-S13), which never settles here: the page reads it once, for "Photos", the
// difference and the decision form.
vi.mock("../services/photo-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/photo-api")>()),
  getListingRevisionPhotos: vi.fn(() => new Promise<never>(() => undefined)),
}));
vi.mock("../services/photo-image-transport", () => ({ getListingPhotoImage: vi.fn(() => new Promise<never>(() => undefined)) }));

import { getListingRevisionPhotos } from "../services/photo-api";
import { getListingRevisionLiveDifference } from "../services/publication-api";
import { decideListingRevision, getListingRevisionReview, openListingUnitLocation } from "../services/review-api";
import { getListingRevision } from "../services/revision-api";
import { getListingEarlierListings, getListingTakedownMarks } from "../services/takedown-api";

import { RevisionReviewView } from "./revision-review-view";

const v = en.ListingPublish.review;
const LISTING_ID = "01JG000000000000000000000L";

const TERMS: ListingTerms = {
  monthlyRent: { amount: 4500000, currency: "VND", unit: "MONTH" },
  deposit: { basis: "MONTHS", months: 2, amount: null, currency: null },
  minimumTermMonths: 6,
  paymentPeriodMonths: 1,
  mandatoryFees: [],
};

const REVIEW: ListingRevisionReview = {
  listingId: LISTING_ID,
  code: "TD-7K3M-Q9TX",
  revisionNo: 2,
  status: "PENDING_REVIEW",
  dataVersion: 9,
  viewerMayReview: true,
  notEligibleReasons: [],
  advertising: {
    allowed: true,
    ended: false,
    reasonGroups: [],
    endDate: "2027-05-31",
    interiorPhotos: true,
    exteriorPhotos: false,
    termsInEffect: TERMS,
    pending: null,
  },
  termsMatch: "IN_EFFECT",
  unit: { unitCode: "A-101", availability: "AVAILABLE", availabilityDiffers: true },
  freshness: { confirmedOn: "2026-11-20", validThrough: "2026-12-04", deadlinePassed: false, latestValid: true },
  checklist: [
    "CONTENT_MATCHES_UNIT",
    "PHOTOS_FOLLOW_RULES",
    "TEXT_FOLLOWS_RULES",
    "TERMS_MATCH_AGREEMENT",
    "NO_FRAUD_SIGNS",
    "AGREEMENT_END_AND_RIGHT",
    "EARLIER_LISTINGS_CHECKED",
  ],
};

const REVISION: ListingRevisionDetail = {
  listingId: LISTING_ID,
  revisionNo: 2,
  status: "PENDING_REVIEW",
  createdAt: "2026-11-20T03:15:00Z",
  updatedAt: "2026-11-21T03:15:00Z",
  title: "Phòng trọ gần trường đại học",
  description: "Phòng rộng.\nGần chợ.",
  features: {
    furnishing: null,
    airConditioner: true,
    waterHeater: false,
    fridge: false,
    washingMachine: null,
    kitchen: null,
    balcony: false,
    elevator: false,
    motorbikeParking: false,
    carParking: false,
    internet: false,
    pets: null,
    noSharedLandlord: false,
    flexibleHours: false,
  },
  termsSnapshot: { source: "IN_EFFECT", pendingStartDate: null, capturedAt: "2026-11-21T02:00:00Z", terms: TERMS },
  unitSnapshot: {
    assetType: "HOUSE",
    provinceCode: "79",
    provinceName: "Thành phố Hồ Chí Minh",
    wardCode: "26734",
    wardName: "Phường Bến Thành",
    bedrooms: 2,
    bathrooms: 1,
    areaSqm: 25.5,
  },
  submittedAt: "2026-11-21T03:00:00Z",
  dataVersion: 9,
  problems: [],
};

const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, replayed: false, data });
const http = (status: number, code: string): ApiResult<never> => ({ ok: false, kind: "http", status, code, fieldErrors: [] });

/** A promise with its resolver, to hold an answer until the test lets it go. */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

function renderView(revisionNo = "2") {
  return render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <RevisionReviewView listingId={LISTING_ID} revisionNo={revisionNo} />
    </NextIntlClientProvider>,
  );
}

const region = (name: string) => screen.getByRole("region", { name });

describe("RevisionReviewView (listing-publish US-4 AC-2, spec section 6, E06S4-D11, D17)", () => {
  beforeEach(() => {
    for (const call of [getListingRevisionReview, getListingRevision, decideListingRevision, openListingUnitLocation]) vi.mocked(call).mockReset();
  });

  it("revisionReviewView_ready_sectionsHeaderCodeNoLocation: the header with the review read's code, the content, Agreement, Terms check, Unit, Freshness and Checklist; no real location until asked", async () => {
    vi.mocked(getListingRevisionReview).mockResolvedValueOnce(ok(REVIEW));
    vi.mocked(getListingRevision).mockResolvedValueOnce(ok(REVISION));
    const view = renderView();

    expect(await screen.findByRole("heading", { level: 1, name: "Review of listing TD-7K3M-Q9TX" })).toBeTruthy();
    expect(getListingRevisionReview).toHaveBeenCalledWith(LISTING_ID, 2);
    expect(getListingRevision).toHaveBeenCalledWith(LISTING_ID, 2);
    expect(screen.getByText("Revision 2: Pending review")).toBeTruthy();
    expect(screen.getByRole("link", { name: v.backToQueue }).getAttribute("href")).toBe("/workspace/listings/reviews");
    expect(screen.queryByText(v.notEligible)).toBeNull();

    expect(within(region(v.content)).getByText("Phòng trọ gần trường đại học")).toBeTruthy();
    expect(within(region(v.content)).getByText("Rent: 4,500,000 VND / month", { selector: "li" })).toBeTruthy();
    const agreement = region(v.agreement.heading);
    for (const text of [v.agreement.allowed, "Ends on May 31, 2027", "Interior photos: Yes", "Exterior photos: No"]) {
      expect(within(agreement).getByText(text)).toBeTruthy();
    }
    expect(within(region(v.termsCheck)).getByText(v.termsMatch.IN_EFFECT)).toBeTruthy();
    const unit = region(v.unit.heading);
    for (const text of ["A-101", "Phường Bến Thành", v.availabilities.AVAILABLE, v.unit.availabilityDiffers]) {
      expect(within(unit).getByText(text)).toBeTruthy();
    }
    expect(within(unit).getByRole("button", { name: v.location.show })).toBeTruthy();
    expect(within(unit).queryByText(v.location.label)).toBeNull();
    expect(openListingUnitLocation).not.toHaveBeenCalled();
    const freshness = region(v.freshness.heading);
    expect(within(freshness).getByText("Latest valid confirmation: Nov 20, 2026")).toBeTruthy();
    expect(within(freshness).getByText("Valid through: Dec 4, 2026")).toBeTruthy();
    expect(within(region(v.checklist)).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      v.checks.CONTENT_MATCHES_UNIT,
      v.checks.PHOTOS_FOLLOW_RULES,
      v.checks.TEXT_FOLLOWS_RULES,
      v.checks.TERMS_MATCH_AGREEMENT,
      v.checks.NO_FRAUD_SIGNS,
      v.checks.AGREEMENT_END_AND_RIGHT,
      v.checks.EARLIER_LISTINGS_CHECKED,
    ]);
    // "Photos" stands right after the changes from the live revision (E06-S13).
    const photos = screen.queryByRole("region", { name: "Photos" });
    expect([photos?.previousElementSibling, photos?.nextElementSibling]).toEqual([region(en.ListingPublish.liveDifference.title), agreement]);
    view.unmount();

    // A reader who may not decide: the eligibility line with the reasons, no location button.
    vi.mocked(getListingRevisionReview).mockResolvedValueOnce(
      ok({ ...REVIEW, viewerMayReview: false, notEligibleReasons: ["AUTHOR", "ASSIGNED_SALE"], freshness: { ...REVIEW.freshness, deadlinePassed: true, latestValid: false } }),
    );
    vi.mocked(getListingRevision).mockResolvedValueOnce(ok(REVISION));
    renderView();
    expect(await screen.findByText(v.notEligible)).toBeTruthy();
    expect(screen.getByText(v.ineligible.AUTHOR)).toBeTruthy();
    expect(screen.getByText(v.ineligible.ASSIGNED_SALE)).toBeTruthy();
    expect(screen.queryByRole("button", { name: v.location.show })).toBeNull();
    expect(within(region(v.freshness.heading)).getByText(v.freshness.expired)).toBeTruthy();
    expect(within(region(v.freshness.heading)).getByText(v.freshness.notValid)).toBeTruthy();
  });

  it("revisionReviewView_ready_openListingAfterBackToQueue: the header links 'Open the listing' to the listing page, right after 'Back to the queue', for every reader of the page; the 403 and 404 states have no such link (listing-publish E06S8-D15, SU-7)", async () => {
    vi.mocked(getListingRevisionReview).mockResolvedValueOnce(ok({ ...REVIEW, viewerMayReview: false, notEligibleReasons: ["NOT_A_REVIEWER"] }));
    vi.mocked(getListingRevision).mockResolvedValueOnce(ok(REVISION));
    let view = renderView();

    const open = await screen.findByRole("link", { name: "Open the listing" });
    expect(open.getAttribute("href")).toBe(`/workspace/listings/${LISTING_ID}`);
    const back = screen.getByRole("link", { name: v.backToQueue });
    expect(back.nextElementSibling).toBe(open);
    view.unmount();

    for (const [review, revision, sentence] of [
      [http(403, "FORBIDDEN"), ok(REVISION), v.forbidden],
      [http(404, "NOT_FOUND"), http(404, "NOT_FOUND"), v.notFound],
    ] as const) {
      vi.mocked(getListingRevisionReview).mockResolvedValueOnce(review);
      vi.mocked(getListingRevision).mockResolvedValueOnce(revision);
      view = renderView();
      expect(await screen.findByText(sentence)).toBeTruthy();
      expect(screen.queryByRole("link", { name: "Open the listing" })).toBeNull();
      view.unmount();
    }
  });

  it("revisionReviewView_states_loading403404ErrorRetry: 'Loading the review…' until both reads answered; the 403 and 404 sentences; an error with Try again reading both again; a revision number not in canonical form is the 404 with no request", async () => {
    const review = deferred<ApiResult<ListingRevisionReview>>();
    const revision = deferred<ApiResult<ListingRevisionDetail>>();
    vi.mocked(getListingRevisionReview).mockReturnValueOnce(review.promise);
    vi.mocked(getListingRevision).mockReturnValueOnce(revision.promise);
    let view = renderView();

    expect(screen.getByRole("status").textContent).toBe(v.loading);
    review.resolve(ok(REVIEW));
    await waitFor(() => expect(getListingRevisionReview).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("status").textContent).toBe(v.loading);
    revision.resolve(http(500, "INTERNAL_ERROR"));
    expect(await screen.findByText(v.loadFailed)).toBeTruthy();
    vi.mocked(getListingRevisionReview).mockResolvedValueOnce(ok(REVIEW));
    vi.mocked(getListingRevision).mockResolvedValueOnce(ok(REVISION));
    fireEvent.click(screen.getByRole("button", { name: v.retry }));
    expect(await screen.findByRole("heading", { level: 1, name: "Review of listing TD-7K3M-Q9TX" })).toBeTruthy();
    expect(getListingRevisionReview).toHaveBeenCalledTimes(2);
    expect(getListingRevision).toHaveBeenCalledTimes(2);
    view.unmount();

    vi.mocked(getListingRevisionReview).mockResolvedValueOnce(http(403, "FORBIDDEN"));
    vi.mocked(getListingRevision).mockResolvedValueOnce(ok(REVISION));
    view = renderView();
    expect(await screen.findByText(v.forbidden)).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    view.unmount();

    vi.mocked(getListingRevisionReview).mockResolvedValueOnce(http(404, "NOT_FOUND"));
    vi.mocked(getListingRevision).mockResolvedValueOnce(http(404, "NOT_FOUND"));
    view = renderView();
    expect(await screen.findByText(v.notFound)).toBeTruthy();
    expect(screen.getByRole("link", { name: v.backToQueue }).getAttribute("href")).toBe("/workspace/listings/reviews");
    view.unmount();

    vi.mocked(getListingRevisionReview).mockClear();
    vi.mocked(getListingRevision).mockClear();
    renderView("01");
    expect(screen.getByText(v.notFound)).toBeTruthy();
    expect(screen.getByRole("link", { name: v.backToQueue })).toBeTruthy();
    expect(getListingRevisionReview).not.toHaveBeenCalled();
    expect(getListingRevision).not.toHaveBeenCalled();
  });

  it("revisionReviewView_oneReadFailed_errorNotHalfPage: one read answered and the other failed is the error with Try again, never half a page", async () => {
    vi.mocked(getListingRevisionReview).mockResolvedValueOnce(ok(REVIEW));
    vi.mocked(getListingRevision).mockResolvedValueOnce({ ok: false, kind: "network" });
    const view = renderView();

    expect(await screen.findByText(v.loadFailed)).toBeTruthy();
    expect(screen.getByRole("button", { name: v.retry })).toBeTruthy();
    expect(screen.queryByText(/TD-7K3M-Q9TX/)).toBeNull();
    expect(screen.queryByRole("region")).toBeNull();
    view.unmount();

    vi.mocked(getListingRevisionReview).mockResolvedValueOnce(http(500, "INTERNAL_ERROR"));
    vi.mocked(getListingRevision).mockResolvedValueOnce(ok(REVISION));
    renderView();
    expect(await screen.findByText(v.loadFailed)).toBeTruthy();
    expect(screen.queryByText("Phòng trọ gần trường đại học")).toBeNull();
  });

  it("revisionReviewView_content_textOnly: the title and description are shown as text, with no element or link of their own", async () => {
    const title = '<b>Rẻ</b> <a href="https://example.com">xem</a>';
    const description = "<img src=x onerror=alert(1)> https://example.com\n<i>đẹp</i>";
    vi.mocked(getListingRevisionReview).mockResolvedValueOnce(ok(REVIEW));
    vi.mocked(getListingRevision).mockResolvedValueOnce(ok({ ...REVISION, title, description }));
    renderView();

    const content = await screen.findByRole("region", { name: v.content });
    expect(within(content).getByText(title)).toBeTruthy();
    expect(within(content).getByText((_, element) => element?.textContent === description && element.tagName === "DD")).toBeTruthy();
    expect(content.querySelector("b, i, img, a")).toBeNull();
  });

  // The decision and the re-read in place after its answer (spec section 6, E06S4-D17; Task B5 mounts the form).

  const d = v.decision;
  const change = (status: "NEEDS_CHANGES" | "APPROVED", dataVersion: number) =>
    ok({ listingId: LISTING_ID, revisionNo: 2, status, dataVersion }) as Awaited<ReturnType<typeof decideListingRevision>>;
  const refusal = (status: number, code: string, fields: string[] = []) =>
    ({ ok: false, kind: "http", status, code, fieldErrors: fields.map((field) => ({ field, message: "Fixed server message." })) }) as Awaited<
      ReturnType<typeof decideListingRevision>
    >;
  const decided = (status: ListingRevisionReview["status"], reasons: ListingRevisionReview["notEligibleReasons"]) =>
    ok({ ...REVIEW, status, dataVersion: 10, viewerMayReview: false, notEligibleReasons: reasons });
  const formShown = () => screen.queryByRole("group", { name: d.outcome }) !== null;
  const submit = () => screen.getByRole("button", { name: d.submit }) as HTMLButtonElement;
  const noteValue = () => (screen.queryByRole("textbox", { name: d.note }) as HTMLTextAreaElement | null)?.value;

  /** The page ready for a reviewer who may decide, with a return chosen, one reason ticked and a note typed. */
  async function readyWithReturn() {
    vi.mocked(getListingRevisionReview).mockResolvedValueOnce(ok(REVIEW));
    vi.mocked(getListingRevision).mockResolvedValueOnce(ok(REVISION));
    const view = renderView();
    fireEvent.click(await screen.findByRole("radio", { name: v.outcomes.NEEDS_CHANGES }));
    fireEvent.click(screen.getByRole("checkbox", { name: v.changeReasons.MISSING_INFORMATION }));
    fireEvent.change(screen.getByRole("textbox", { name: d.note }), { target: { value: "Thiếu diện tích." } });
    return view;
  }

  it("revisionReviewView_concurrent_rereadKeepsValuesSendsNewVersion: after 409 CONCURRENT_MODIFICATION both reads run again in place, the form keeps everything chosen and typed, says the listing changed, and sends the re-read's data version", async () => {
    await readyWithReturn();
    const review = deferred<ApiResult<ListingRevisionReview>>();
    const revision = deferred<ApiResult<ListingRevisionDetail>>();
    vi.mocked(getListingRevisionReview).mockReturnValueOnce(review.promise);
    vi.mocked(getListingRevision).mockReturnValueOnce(revision.promise);
    vi.mocked(decideListingRevision).mockResolvedValueOnce(refusal(409, "CONCURRENT_MODIFICATION")).mockResolvedValueOnce(change("NEEDS_CHANGES", 11));

    fireEvent.click(submit());
    await waitFor(() => expect(getListingRevisionReview).toHaveBeenCalledTimes(2));
    expect(getListingRevision).toHaveBeenCalledTimes(2);
    expect(vi.mocked(decideListingRevision).mock.calls[0]?.[2]).toMatchObject({ dataVersion: 9 });
    // No loading state: the page stays with its form while the reads run; the form waits for them.
    expect(screen.queryByText(v.loading)).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Review of listing TD-7K3M-Q9TX" })).toBeTruthy();
    expect(submit().disabled).toBe(true);

    review.resolve(ok({ ...REVIEW, dataVersion: 10 }));
    revision.resolve(ok({ ...REVISION, dataVersion: 10 }));
    await waitFor(() => expect(submit().disabled).toBe(false));
    expect((screen.getByRole("alert") as HTMLElement).textContent).toBe(d.answers.concurrent);
    expect((screen.getByRole("radio", { name: v.outcomes.NEEDS_CHANGES }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole("checkbox", { name: v.changeReasons.MISSING_INFORMATION }) as HTMLInputElement).checked).toBe(true);
    expect(noteValue()).toBe("Thiếu diện tích.");

    vi.mocked(getListingRevisionReview).mockReturnValue(new Promise(() => undefined));
    vi.mocked(getListingRevision).mockReturnValue(new Promise(() => undefined));
    fireEvent.click(submit());
    await waitFor(() => expect(decideListingRevision).toHaveBeenCalledTimes(2));
    expect(vi.mocked(decideListingRevision).mock.calls[1]?.[2]).toEqual({
      dataVersion: 10,
      outcome: "NEEDS_CHANGES",
      changeReasons: ["MISSING_INFORMATION"],
      note: "Thiếu diện tích.",
    });
  });

  it("revisionReviewView_ready_liveDifferenceAfterContent: 'Changes from the live revision' sits right after 'Content', reads the asked revision's difference, and reads it again when the page re-reads after a decision (E06-S6)", async () => {
    vi.mocked(getListingRevisionLiveDifference).mockClear();
    await readyWithReturn();

    const content = region(v.content);
    const difference = region(en.ListingPublish.liveDifference.title);
    const agreement = region(v.agreement.heading);
    expect([
      Boolean(content.compareDocumentPosition(difference) & Node.DOCUMENT_POSITION_FOLLOWING),
      Boolean(difference.compareDocumentPosition(agreement) & Node.DOCUMENT_POSITION_FOLLOWING),
    ]).toEqual([true, true]);
    expect(within(difference).getByText(en.ListingPublish.liveDifference.loading)).toBeTruthy();
    expect(getListingRevisionLiveDifference).toHaveBeenCalledTimes(1);
    expect(getListingRevisionLiveDifference).toHaveBeenCalledWith(LISTING_ID, 2);

    vi.mocked(getListingRevisionReview).mockReturnValue(new Promise(() => undefined));
    vi.mocked(getListingRevision).mockReturnValue(new Promise(() => undefined));
    vi.mocked(decideListingRevision).mockResolvedValueOnce(change("NEEDS_CHANGES", 10));
    fireEvent.click(submit());
    await waitFor(() => expect(getListingRevisionReview).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(getListingRevisionLiveDifference).toHaveBeenCalledTimes(2));
    expect(within(region(en.ListingPublish.liveDifference.title)).getByText(en.ListingPublish.liveDifference.loading)).toBeTruthy();
  });

  /**
   * Presses "Send decision" in the microtask after the commit that enables it. React runs that commit's passive effects
   * in a later task, after the paint it asks for, so a quick press lands before them; a native click, since the press
   * happens inside `waitFor`, where Testing Library turns React's act environment off.
   */
  function pressWhenEnabled(): Promise<void> {
    return new Promise((done) => {
      const observer = new MutationObserver(() => {
        const button = screen.queryByRole("button", { name: d.submit }) as HTMLButtonElement | null;
        if (button === null || button.disabled) return;
        observer.disconnect();
        button.click();
        done();
      });
      observer.observe(document.body, { attributes: true, childList: true, subtree: true });
    });
  }

  it("revisionReviewView_rereadAnswer_pressBeforeEffectsSendsNewVersion: a press in the moment the re-read's answer enables 'Send decision', before React has run that render's effects, sends the re-read's data version, never the one read before", async () => {
    await readyWithReturn();
    const review = deferred<ApiResult<ListingRevisionReview>>();
    const revision = deferred<ApiResult<ListingRevisionDetail>>();
    vi.mocked(getListingRevisionReview).mockReturnValueOnce(review.promise).mockReturnValue(new Promise(() => undefined));
    vi.mocked(getListingRevision).mockReturnValueOnce(revision.promise).mockReturnValue(new Promise(() => undefined));
    vi.mocked(decideListingRevision).mockResolvedValueOnce(refusal(409, "CONCURRENT_MODIFICATION")).mockResolvedValueOnce(change("NEEDS_CHANGES", 11));

    fireEvent.click(submit());
    await waitFor(() => expect(getListingRevisionReview).toHaveBeenCalledTimes(2));
    expect(submit().disabled).toBe(true);

    const pressed = pressWhenEnabled();
    review.resolve(ok({ ...REVIEW, dataVersion: 10 }));
    revision.resolve(ok({ ...REVISION, dataVersion: 10 }));
    await waitFor(() => expect(decideListingRevision).toHaveBeenCalledTimes(2));
    await pressed;
    expect(vi.mocked(decideListingRevision).mock.calls[1]?.[2]).toEqual({
      dataVersion: 10,
      outcome: "NEEDS_CHANGES",
      changeReasons: ["MISSING_INFORMATION"],
      note: "Thiếu diện tích.",
    });
  });

  it("revisionReviewView_notPendingOrArchived_formGoneSentenceReasons: after 409 REVISION_NOT_PENDING, 409 LISTING_ARCHIVED or 403 REVIEWER_NOT_INDEPENDENT both reads run again, the form is gone, the answer's sentence stays and the eligibility line shows the re-read's reasons", async () => {
    const rows: [ReturnType<typeof refusal>, string, ListingRevisionReview["notEligibleReasons"], string][] = [
      [refusal(409, "REVISION_NOT_PENDING"), d.answers.notPending, ["NOT_PENDING"], v.ineligible.NOT_PENDING],
      [refusal(409, "LISTING_ARCHIVED"), d.answers.archived, ["LISTING_ARCHIVED"], v.ineligible.LISTING_ARCHIVED],
      [refusal(403, "REVIEWER_NOT_INDEPENDENT", ["reasons.ASSIGNED_SALE"]), d.answers.notIndependent, ["ASSIGNED_SALE"], v.ineligible.ASSIGNED_SALE],
    ];
    for (const [answer, sentence, reasons, reasonText] of rows) {
      const view = await readyWithReturn();
      vi.mocked(decideListingRevision).mockResolvedValueOnce(answer);
      vi.mocked(getListingRevisionReview).mockResolvedValueOnce(decided("PENDING_REVIEW", reasons));
      vi.mocked(getListingRevision).mockResolvedValueOnce(ok({ ...REVISION, dataVersion: 10 }));
      fireEvent.click(submit());

      await waitFor(() => expect(formShown()).toBe(false));
      expect(screen.getByRole("alert").querySelector("p")?.textContent).toBe(sentence);
      expect(screen.getByText(v.notEligible)).toBeTruthy();
      expect(within(screen.getByText(v.notEligible).closest("[role=status]") as HTMLElement).getByText(reasonText)).toBeTruthy();
      expect(screen.queryByRole("button", { name: v.location.show })).toBeNull();
      expect(screen.getByRole("heading", { level: 1, name: "Review of listing TD-7K3M-Q9TX" })).toBeTruthy();
      view.unmount();
      vi.mocked(getListingRevisionReview).mockReset();
      vi.mocked(getListingRevision).mockReset();
    }
  });

  it("revisionReviewView_termsMismatch_keepsFormApproveDisabled: after 409 REVISION_TERMS_MISMATCH the re-read's terms check shows, and Approve waits on the terms, also with every check confirmed again", async () => {
    vi.mocked(getListingRevisionReview).mockResolvedValueOnce(ok(REVIEW)).mockResolvedValueOnce(ok({ ...REVIEW, dataVersion: 10, termsMatch: "NONE" }));
    vi.mocked(getListingRevision).mockResolvedValueOnce(ok(REVISION)).mockResolvedValueOnce(ok({ ...REVISION, dataVersion: 10 }));
    vi.mocked(decideListingRevision).mockResolvedValueOnce(refusal(409, "REVISION_TERMS_MISMATCH"));
    renderView();
    fireEvent.click(await screen.findByRole("radio", { name: v.outcomes.APPROVED }));
    for (const code of REVIEW.checklist) fireEvent.click(screen.getByRole("checkbox", { name: v.checks[code] }));
    fireEvent.click(submit());

    await waitFor(() => expect(within(region(v.termsCheck)).queryByText(v.termsMatch.NONE)).not.toBeNull());
    // The form's answer commits when its action ends, which may be just after the re-read's answer.
    await waitFor(() => expect(screen.queryByRole("alert")?.textContent).toBe(d.answers.termsMismatch));
    expect(formShown()).toBe(true);
    for (const code of REVIEW.checklist) {
      const box = screen.getByRole("checkbox", { name: v.checks[code] }) as HTMLInputElement;
      expect(box.checked).toBe(false);
      fireEvent.click(box);
      expect(box.checked).toBe(true);
    }
    expect(submit().disabled).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: v.outcomes.NEEDS_CHANGES }));
    expect(submit().disabled).toBe(false);
  });

  it("revisionReviewView_rereadOtherChecklist_everyBoxOfItWaits: when the re-read lists more checks, the form shows them and waits for each of them, those ticked before included (SV-413, SV-485)", async () => {
    const five: ListingRevisionReview["checklist"] = [
      "CONTENT_MATCHES_UNIT",
      "TEXT_FOLLOWS_RULES",
      "TERMS_MATCH_AGREEMENT",
      "NO_FRAUD_SIGNS",
      "AGREEMENT_END_AND_RIGHT",
    ];
    const seven: ListingRevisionReview["checklist"] = [...five, "PHOTOS_FOLLOW_RULES", "EARLIER_LISTINGS_CHECKED"];
    vi.mocked(getListingRevisionReview).mockResolvedValueOnce(ok({ ...REVIEW, checklist: five })).mockResolvedValueOnce(ok({ ...REVIEW, dataVersion: 10, checklist: seven }));
    vi.mocked(getListingRevision).mockResolvedValueOnce(ok(REVISION)).mockResolvedValueOnce(ok({ ...REVISION, dataVersion: 10 }));
    vi.mocked(decideListingRevision).mockResolvedValueOnce(refusal(409, "CONCURRENT_MODIFICATION"));
    renderView();
    fireEvent.click(await screen.findByRole("radio", { name: v.outcomes.APPROVED }));
    for (const code of five) fireEvent.click(screen.getByRole("checkbox", { name: v.checks[code] }));
    fireEvent.click(submit());

    const boxes = () => within(screen.getByRole("group", { name: d.checks })).getAllByRole("checkbox") as HTMLInputElement[];
    await waitFor(() => expect(boxes().length).toBe(7));
    // The form's answer commits when its action ends, which may be just after the re-read's answer.
    await waitFor(() => expect(screen.queryByRole("alert")?.textContent).toBe(d.answers.concurrent));
    expect(boxes().map((box) => box.checked)).toEqual(seven.map(() => false));
    for (const box of boxes().slice(0, 5)) fireEvent.click(box);
    expect(submit().disabled).toBe(true);

    for (const box of boxes().slice(5)) fireEvent.click(box);
    expect(submit().disabled).toBe(false);
  });

  it("revisionReviewView_rereadAfterARefusal_ticksAreConfirmedAgain: a check is confirmed for the review that was read: once it was read again the boxes are off, the form says so, and the approval waits; the outcome stays (SV-485)", async () => {
    vi.mocked(getListingRevisionReview).mockResolvedValueOnce(ok(REVIEW)).mockResolvedValueOnce(ok({ ...REVIEW, dataVersion: 10 }));
    vi.mocked(getListingRevision).mockResolvedValueOnce(ok(REVISION)).mockResolvedValueOnce(ok({ ...REVISION, dataVersion: 10 }));
    vi.mocked(decideListingRevision).mockResolvedValueOnce(refusal(409, "CONCURRENT_MODIFICATION"));
    renderView();
    fireEvent.click(await screen.findByRole("radio", { name: v.outcomes.APPROVED }));
    const boxes = () => within(screen.getByRole("group", { name: d.checks })).getAllByRole("checkbox") as HTMLInputElement[];
    expect(screen.queryByText(d.checksAgain)).toBeNull();
    for (const box of boxes()) fireEvent.click(box);
    expect(submit().disabled).toBe(false);
    fireEvent.click(submit());

    await waitFor(() => expect(screen.queryByRole("alert")?.textContent).toBe(d.answers.concurrent));
    await waitFor(() => expect(boxes().map((box) => box.checked)).toEqual(REVIEW.checklist.map(() => false)));
    expect((screen.getByRole("radio", { name: v.outcomes.APPROVED }) as HTMLInputElement).checked).toBe(true);
    expect(submit().disabled).toBe(true);
    const why = screen.getByText(d.checksAgain);
    expect(why.getAttribute("role")).toBe("status");
    expect(screen.getByRole("group", { name: d.checks }).getAttribute("aria-describedby")).toBe(why.id);

    for (const box of boxes()) fireEvent.click(box);
    expect(screen.queryByText(d.checksAgain)).toBeNull();
    expect(submit().disabled).toBe(false);
  });

  // What the checks are about: the data version (above), the terms match and the agreement here; the marks and the photos below.
  it.each([
    ["theSame", {}, true],
    ["anotherUnitState", { unit: { ...REVIEW.unit, availabilityDiffers: false } }, true],
    ["anotherTermsMatch", { termsMatch: "PENDING_START" as const }, false],
    ["anotherAgreement", { advertising: { ...REVIEW.advertising!, endDate: "2027-01-31" } }, false],
  ])("revisionReviewView_rereadBrings_%s_ticksStayOnlyWhenNothingTheyAreAboutChanged (SV-485)", async (_name, change, stay) => {
    vi.mocked(getListingRevisionReview).mockResolvedValueOnce(ok(REVIEW)).mockResolvedValueOnce(ok({ ...REVIEW, code: "TD-REREAD", ...change }));
    vi.mocked(getListingRevision).mockResolvedValue(ok(REVISION));
    vi.mocked(decideListingRevision).mockResolvedValueOnce(refusal(409, "CONCURRENT_MODIFICATION"));
    renderView();
    fireEvent.click(await screen.findByRole("radio", { name: v.outcomes.APPROVED }));
    for (const code of REVIEW.checklist) fireEvent.click(screen.getByRole("checkbox", { name: v.checks[code] }));
    fireEvent.click(submit());
    expect(await screen.findByRole("heading", { level: 1, name: "Review of listing TD-REREAD" })).toBeTruthy();
    expect(screen.getAllByRole("checkbox", { checked: stay })).toHaveLength(REVIEW.checklist.length);
    expect(screen.queryByText(d.checksAgain) === null).toBe(stay);
    await waitFor(() => expect(submit().disabled).toBe(!stay));
    expect((screen.getByRole("radio", { name: v.outcomes.APPROVED }) as HTMLInputElement).checked).toBe(true);
  });

  it("revisionReviewView_rereadFailsThenAnswers_ticksAreConfirmedAgain: the ticks go also when only 'Try again' brought the review (SV-485)", async () => {
    vi.mocked(getListingRevisionReview).mockResolvedValueOnce(ok(REVIEW)).mockResolvedValueOnce(http(500, "INTERNAL_ERROR")).mockResolvedValueOnce(ok({ ...REVIEW, dataVersion: 10 }));
    vi.mocked(getListingRevision).mockResolvedValue(ok(REVISION));
    vi.mocked(decideListingRevision).mockResolvedValueOnce(refusal(409, "CONCURRENT_MODIFICATION"));
    renderView();
    fireEvent.click(await screen.findByRole("radio", { name: v.outcomes.APPROVED }));
    for (const code of REVIEW.checklist) fireEvent.click(screen.getByRole("checkbox", { name: v.checks[code] }));
    fireEvent.click(submit());
    expect(await screen.findByText(v.rereadFailed)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: v.retry }));
    expect(await screen.findByText(d.checksAgain)).toBeTruthy();
    expect(screen.getAllByRole("checkbox", { checked: false })).toHaveLength(REVIEW.checklist.length);
  });

  it("revisionReviewView_decided_rereadShowsRecorded: after a 200 both reads run again in place; 'Decision recorded.', the new status and no form", async () => {
    await readyWithReturn();
    vi.mocked(decideListingRevision).mockResolvedValueOnce(change("NEEDS_CHANGES", 10));
    vi.mocked(getListingRevisionReview).mockResolvedValueOnce(decided("NEEDS_CHANGES", ["NOT_PENDING"]));
    vi.mocked(getListingRevision).mockResolvedValueOnce(ok({ ...REVISION, status: "NEEDS_CHANGES", dataVersion: 10 }));
    fireEvent.click(submit());

    expect(await screen.findByText(v.recorded)).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("Revision 2: Needs changes")).not.toBeNull());
    expect(formShown()).toBe(false);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(getListingRevisionReview).toHaveBeenCalledTimes(2);
    expect(getListingRevision).toHaveBeenCalledTimes(2);
  });

  it("revisionReviewView_rereadFails_keepsShownWithoutFormRetry: a re-read that fails keeps what is shown without the form, with Try again, which reads both again in place", async () => {
    await readyWithReturn();
    vi.mocked(decideListingRevision).mockResolvedValueOnce(refusal(409, "CONCURRENT_MODIFICATION"));
    vi.mocked(getListingRevisionReview).mockResolvedValueOnce(http(500, "INTERNAL_ERROR")).mockResolvedValueOnce(ok({ ...REVIEW, dataVersion: 10 }));
    vi.mocked(getListingRevision).mockResolvedValueOnce(ok(REVISION)).mockResolvedValueOnce(ok({ ...REVISION, dataVersion: 10 }));
    fireEvent.click(submit());

    expect(await screen.findByText(v.rereadFailed)).toBeTruthy();
    expect(formShown()).toBe(false);
    expect(screen.getByRole("heading", { level: 1, name: "Review of listing TD-7K3M-Q9TX" })).toBeTruthy();
    expect(within(region(v.content)).getByText("Phòng trọ gần trường đại học")).toBeTruthy();
    expect(screen.queryByText(v.loading)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: v.retry }));
    await waitFor(() => expect(formShown()).toBe(true));
    expect(getListingRevisionReview).toHaveBeenCalledTimes(3);
    expect(getListingRevision).toHaveBeenCalledTimes(3);
    expect(screen.queryByText(v.rereadFailed)).toBeNull();
    expect(screen.queryByText(v.loading)).toBeNull();
  });
});

describe("RevisionReviewView and the takedown mark (listing-publish E06-S9, US-4 AC-2, AC-7, spec section 6, E06S9-D11, D14, SU-8, SU-9)", () => {
  const d = v.decision;
  const MARKS = ok({
    count: 1,
    detailsShown: true,
    marks: [{ listingCode: "TD-7K2M-9QXP", reasonGroup: "COMPLAINT" as const, note: "Hàng xóm phản ánh.", takenDownAt: "2026-11-29T09:00:00Z", takenDownByName: null }],
  });
  const NO_MARK = ok({ count: 0, detailsShown: true, marks: [] });
  const submit = () => screen.getByRole("button", { name: d.submit }) as HTMLButtonElement;
  const handlingBox = () => screen.queryByRole("textbox", { name: d.handlingNote }) as HTMLTextAreaElement | null;

  /** The page ready for a reviewer who may decide, with Approve chosen and every check ticked. */
  async function readyWithApproval() {
    vi.mocked(getListingRevisionReview).mockResolvedValueOnce(ok(REVIEW));
    vi.mocked(getListingRevision).mockResolvedValueOnce(ok(REVISION));
    const view = renderView();
    fireEvent.click(await screen.findByRole("radio", { name: v.outcomes.APPROVED }));
    for (const code of REVIEW.checklist) fireEvent.click(screen.getByRole("checkbox", { name: v.checks[code] }));
    return view;
  }

  beforeEach(() => {
    for (const call of [getListingRevisionReview, getListingRevision, decideListingRevision]) vi.mocked(call).mockReset();
    vi.mocked(getListingTakedownMarks).mockReset().mockReturnValue(new Promise(() => undefined));
    vi.mocked(getListingEarlierListings).mockReset().mockReturnValue(new Promise(() => undefined));
  });

  it("mountsMarkAndEarlierListingsBeforeTheDecision: 'Takedown mark' and 'Earlier listings and takedowns' sit after the checklist and right before the decision form; the page reads the marks and the earlier listings", async () => {
    vi.mocked(getListingRevisionReview).mockResolvedValueOnce(ok(REVIEW));
    vi.mocked(getListingRevision).mockResolvedValueOnce(ok(REVISION));
    renderView();

    const decision = await screen.findByRole("region", { name: d.heading });
    const checklist = region(v.checklist);
    const mark = region(en.ListingPublish.takedownMarks.title);
    const earlier = region(en.ListingPublish.earlierListings.title);
    expect([
      Boolean(checklist.compareDocumentPosition(mark) & Node.DOCUMENT_POSITION_FOLLOWING),
      mark.nextElementSibling === earlier,
      earlier.nextElementSibling === decision,
    ]).toEqual([true, true, true]);
    await waitFor(() => expect(getListingTakedownMarks).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(getListingTakedownMarks).toHaveBeenCalledWith(LISTING_ID));
    await waitFor(() => expect(getListingEarlierListings).toHaveBeenCalledWith(LISTING_ID));
  });

  it("decisionForm_marksReadPendingOrFailed_noHandlingField: while the marks read is unanswered, and after it failed, there is no 'Handling reason' and Approve sends today's body", async () => {
    const marks = deferred<Awaited<ReturnType<typeof getListingTakedownMarks>>>();
    vi.mocked(getListingTakedownMarks).mockReset().mockReturnValueOnce(marks.promise).mockReturnValue(new Promise(() => undefined));
    await readyWithApproval();
    expect(handlingBox()).toBeNull();
    expect(submit().disabled).toBe(false);

    marks.resolve(http(500, "INTERNAL_ERROR"));
    expect(await within(region(en.ListingPublish.takedownMarks.title)).findByText(en.ListingPublish.takedownMarks.loadError)).toBeTruthy();
    expect(handlingBox()).toBeNull();
    vi.mocked(decideListingRevision).mockResolvedValueOnce(ok({ listingId: LISTING_ID, revisionNo: 2, status: "APPROVED", dataVersion: 10 }) as never);
    vi.mocked(getListingRevisionReview).mockReturnValue(new Promise(() => undefined));
    vi.mocked(getListingRevision).mockReturnValue(new Promise(() => undefined));
    fireEvent.click(submit());
    await waitFor(() => expect(decideListingRevision).toHaveBeenCalledTimes(1));
    expect(vi.mocked(decideListingRevision).mock.calls[0]?.[2]).toStrictEqual({ dataVersion: 9, outcome: "APPROVED", checks: REVIEW.checklist });
  });

  it("decisionForm_handlingMismatch_waitsForTheMarks: after a 409 TAKEDOWN_HANDLING_MISMATCH 'Send decision' waits until the marks answered too, not only the review and the revision; a failed marks read lets it go again (SV-347)", async () => {
    for (const [answer, enabled] of [
      [MARKS, false],
      [http(500, "INTERNAL_ERROR"), true],
    ] as const) {
      const marks = deferred<Awaited<ReturnType<typeof getListingTakedownMarks>>>();
      vi.mocked(getListingTakedownMarks).mockReset().mockResolvedValueOnce(NO_MARK).mockReturnValueOnce(marks.promise);
      vi.mocked(getListingRevisionReview).mockReset();
      vi.mocked(getListingRevision).mockReset();
      const view = await readyWithApproval();
      vi.mocked(decideListingRevision).mockResolvedValueOnce(
        { ok: false, kind: "http", status: 409, code: "TAKEDOWN_HANDLING_MISMATCH", fieldErrors: [{ field: "handlingNote.REQUIRED", message: "Fixed server message." }] } as never,
      );
      vi.mocked(getListingRevisionReview).mockResolvedValueOnce(ok({ ...REVIEW, code: "TD-REREAD" }));
      vi.mocked(getListingRevision).mockResolvedValueOnce(ok(REVISION));
      fireEvent.click(submit());

      // Both reads of the page answered and are on screen; the marks have not.
      expect(await screen.findByRole("heading", { level: 1, name: "Review of listing TD-REREAD" })).toBeTruthy();
      await waitFor(() => expect(screen.queryByRole("alert")?.textContent).toBe(v.handlingMismatch));
      // One of the checks is about the marks: none is confirmed again before those are on the page (SV-485).
      const boxes = () => REVIEW.checklist.map((code) => screen.getByRole("checkbox", { name: v.checks[code] }) as HTMLInputElement);
      expect(boxes().every((box) => box.disabled)).toBe(true);
      expect(submit().disabled).toBe(true);
      expect(handlingBox()).toBeNull();

      marks.resolve(answer);
      // A read that failed says nothing of the marks: the ticks stay.
      await waitFor(() => expect(boxes().map((box) => [box.checked, box.disabled])).toEqual(boxes().map(() => [enabled, false])));
      if (!enabled) for (const box of boxes()) fireEvent.click(box);
      // With a mark the form now waits for its reason; with no answer it sends as before, and the server decides.
      if (enabled) await waitFor(() => expect(submit().disabled).toBe(false));
      else await waitFor(() => expect(handlingBox()).not.toBeNull());
      view.unmount();
    }
  });

  it("revisionReviewView_marksUnreadableThenTheSame_ticksStay (SV-485)", async () => {
    const [failed, again] = [deferred<Awaited<ReturnType<typeof getListingTakedownMarks>>>(), deferred<Awaited<ReturnType<typeof getListingTakedownMarks>>>()];
    vi.mocked(getListingTakedownMarks).mockReset().mockResolvedValueOnce(NO_MARK).mockReturnValueOnce(failed.promise).mockReturnValueOnce(again.promise);
    await readyWithApproval();
    vi.mocked(decideListingRevision).mockResolvedValueOnce({ ok: false, kind: "http", status: 409, code: "CONCURRENT_MODIFICATION", fieldErrors: [] } as never);
    vi.mocked(getListingRevisionReview).mockResolvedValueOnce(ok(REVIEW));
    vi.mocked(getListingRevision).mockResolvedValueOnce(ok(REVISION));
    fireEvent.click(submit());
    const ticked = () => screen.queryAllByRole("checkbox", { checked: true }).length;
    await act(async () => failed.resolve(http(500, "INTERNAL_ERROR")));
    const marks = () => within(region(en.ListingPublish.takedownMarks.title));
    fireEvent.click(await marks().findByRole("button"));
    expect(ticked()).toBe(REVIEW.checklist.length);
    await act(async () => again.resolve(NO_MARK));
    expect(ticked()).toBe(REVIEW.checklist.length);
    expect(screen.queryByText(d.checksAgain)).toBeNull();
  });

  it("decisionForm_handlingMismatch_marksReadAgainValuesKept: a 409 TAKEDOWN_HANDLING_MISMATCH reads the marks again; the field then shows with the mark above it, each check is confirmed again, and the approval sends the typed reason", async () => {
    vi.mocked(getListingTakedownMarks).mockReset().mockResolvedValueOnce(NO_MARK).mockResolvedValueOnce(MARKS);
    await readyWithApproval();
    await waitFor(() => expect(getListingTakedownMarks).toHaveBeenCalledTimes(1));
    expect(handlingBox()).toBeNull();
    vi.mocked(decideListingRevision).mockResolvedValueOnce(
      { ok: false, kind: "http", status: 409, code: "TAKEDOWN_HANDLING_MISMATCH", fieldErrors: [{ field: "handlingNote.REQUIRED", message: "Fixed server message." }] } as never,
    );
    vi.mocked(getListingRevisionReview).mockResolvedValueOnce(ok(REVIEW));
    vi.mocked(getListingRevision).mockResolvedValueOnce(ok(REVISION));
    fireEvent.click(submit());

    await waitFor(() => expect(handlingBox()).not.toBeNull());
    expect(getListingTakedownMarks).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.queryByRole("alert")?.textContent).toBe(v.handlingMismatch));
    // One of the checks is about the takedowns, and the mark was not on the page when it was ticked.
    for (const code of REVIEW.checklist) {
      const box = screen.getByRole("checkbox", { name: v.checks[code] }) as HTMLInputElement;
      expect(box.checked).toBe(false);
      fireEvent.click(box);
    }
    const form = submit().form as HTMLFormElement;
    expect(within(form).getByText(/^TD-7K2M-9QXP · Complaint · Nov 29, 2026, 4:00\sPM · by a staff member$/)).toBeTruthy();
    expect(submit().disabled).toBe(true);

    fireEvent.change(handlingBox() as HTMLTextAreaElement, { target: { value: "Đã kiểm tra với chủ nhà." } });
    expect(submit().disabled).toBe(false);
    vi.mocked(decideListingRevision).mockResolvedValueOnce(ok({ listingId: LISTING_ID, revisionNo: 2, status: "APPROVED", dataVersion: 10 }) as never);
    vi.mocked(getListingRevisionReview).mockReturnValue(new Promise(() => undefined));
    vi.mocked(getListingRevision).mockReturnValue(new Promise(() => undefined));
    fireEvent.click(submit());
    await waitFor(() => expect(decideListingRevision).toHaveBeenCalledTimes(2));
    expect(vi.mocked(decideListingRevision).mock.calls[1]?.[2]).toStrictEqual({
      dataVersion: 9,
      outcome: "APPROVED",
      checks: REVIEW.checklist,
      handlingNote: "Đã kiểm tra với chủ nhà.",
    });
  });
});

describe("RevisionReviewView and the photos (listing-publish E06-S13, US-4 AC-2, spec section 6, E06S13-P14, S13-AC-9, AC-10)", () => {
  const PHOTO: ListingPhotoItem = {
    photoId: "P1",
    status: "READY",
    rejectionReason: null,
    processingDelayed: false,
    spaceLabel: "LIVING_ROOM",
    caption: null,
    capturedOn: "2026-11-20",
    photographerId: "S1",
    photographerName: null,
    addedAt: "2026-11-20T03:00:00Z",
    uploadDeadline: null,
    sizeBytes: 4,
    cover: false,
  };
  const listOf = (...photoIds: string[]) =>
    ok<ListingRevisionPhotos>({
      revisionNo: 2,
      photos: photoIds.map((photoId) => ({ ...PHOTO, photoId })),
      consent: { interior: true, exterior: true, advertisingAllowed: true },
      limit: 20,
      mayUpload: false,
      intakePaused: false,
      servingEnabled: true,
    });
  /** Revision 1 is live, and the asked one adds photo P2 to it. */
  const DIFFERENCE = ok<ListingLiveDifference>({
    revisionNo: 2,
    comparison: "COMPARED",
    live: { revisionNo: 1, wentLiveAt: "2026-11-01T03:00:00Z", title: "Cũ", description: "Cũ", features: REVISION.features, terms: { source: "IN_EFFECT", pendingStartDate: null, capturedAt: "2026-10-31T02:00:00Z", terms: TERMS } },
    changedParts: ["PHOTOS"],
    photos: { addedPhotoIds: ["P2"], removedPhotoIds: [], coverChanged: false, orderChanged: false },
  });
  const openNames = (name: string) =>
    within(region(name))
      .queryAllByRole("button")
      .map((button) => button.getAttribute("aria-label") ?? button.textContent);

  beforeEach(() => {
    vi.mocked(getListingRevisionReview).mockReset().mockResolvedValue(ok(REVIEW));
    vi.mocked(getListingRevision).mockReset().mockResolvedValue(ok(REVISION));
    vi.mocked(decideListingRevision).mockReset();
    vi.mocked(getListingRevisionLiveDifference).mockReset().mockResolvedValue(DIFFERENCE);
    vi.mocked(getListingRevisionPhotos).mockReset();
    vi.mocked(getListingTakedownMarks).mockReset().mockReturnValue(new Promise(() => undefined));
    vi.mocked(getListingEarlierListings).mockReset().mockReturnValue(new Promise(() => undefined));
  });

  it.each([
    ["theSameList", ["P1", "P2"], true],
    ["anotherPhoto", ["P1", "P3"], false],
  ])("revisionReviewView_rereadBringsPhotos_%s_ticksStayOnlyWhenTheyAreTheSame (SV-485)", async (_name, photoIds, stay) => {
    const again = deferred<Awaited<ReturnType<typeof getListingRevisionPhotos>>>();
    vi.mocked(getListingRevisionPhotos).mockResolvedValueOnce(listOf("P1", "P2")).mockReturnValueOnce(again.promise);
    vi.mocked(getListingRevisionReview).mockResolvedValueOnce(ok(REVIEW)).mockResolvedValueOnce(ok({ ...REVIEW, code: "TD-REREAD" }));
    vi.mocked(getListingRevision).mockResolvedValue(ok(REVISION));
    vi.mocked(decideListingRevision).mockResolvedValueOnce({ ok: false, kind: "http", status: 409, code: "CONCURRENT_MODIFICATION", fieldErrors: [] } as never);
    renderView();
    await waitFor(() => expect(openNames("Photos")).toHaveLength(2));
    fireEvent.click(await screen.findByRole("radio", { name: v.outcomes.APPROVED }));
    for (const code of REVIEW.checklist) fireEvent.click(screen.getByRole("checkbox", { name: v.checks[code] }));
    fireEvent.click(screen.getByRole("button", { name: v.decision.submit }));
    expect(await screen.findByRole("heading", { level: 1, name: "Review of listing TD-REREAD" })).toBeTruthy();
    // The list answers after the review: until then nothing of it changed.
    expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(REVIEW.checklist.length);
    await act(async () => again.resolve(listOf(...photoIds)));
    expect(screen.getAllByRole("checkbox", { checked: stay })).toHaveLength(REVIEW.checklist.length);
    expect(screen.queryByText(v.decision.checksAgain) === null).toBe(stay);
  });

  it("revisionReviewView_photos_oneListReadForThePage: the photos section and the added photos of the difference show the one list the page reads with its first reads; a read again in place reads it once more and keeps it on screen until then", async () => {
    vi.mocked(getListingRevisionPhotos).mockResolvedValueOnce(listOf("P1", "P2")).mockReturnValue(new Promise(() => undefined));
    renderView();
    await waitFor(() => expect(openNames("Photos")).toEqual(["Open photo 1", "Open photo 2"]));
    await waitFor(() => expect(openNames(en.ListingPublish.liveDifference.title)).toEqual(["Open photo 2"]));
    expect(vi.mocked(getListingRevisionPhotos).mock.calls).toEqual([[LISTING_ID, 2]]);

    vi.mocked(decideListingRevision).mockResolvedValueOnce({ ok: false, kind: "http", status: 409, code: "CONCURRENT_MODIFICATION", fieldErrors: [] });
    fireEvent.click(screen.getByRole("radio", { name: v.outcomes.NEEDS_CHANGES }));
    fireEvent.click(screen.getByRole("checkbox", { name: v.changeReasons.MISSING_INFORMATION }));
    fireEvent.change(screen.getByRole("textbox", { name: v.decision.note }), { target: { value: "Thiếu diện tích." } });
    fireEvent.click(screen.getByRole("button", { name: v.decision.submit }));
    await waitFor(() => expect(getListingRevisionReview).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("alert")?.textContent).toBe(v.decision.answers.concurrent));
    expect(vi.mocked(getListingRevisionPhotos).mock.calls).toEqual([
      [LISTING_ID, 2],
      [LISTING_ID, 2],
    ]);
    expect(openNames("Photos")).toEqual(["Open photo 1", "Open photo 2"]);
  });

  it("revisionReviewView_photoNotAccepted_namesPhotosOfThatList: the decision form offers the photos of the list the page read, and the return names the chosen one", async () => {
    vi.mocked(getListingRevisionPhotos).mockResolvedValueOnce(listOf("P1", "P2")).mockReturnValue(new Promise(() => undefined));
    vi.mocked(decideListingRevision).mockReturnValue(new Promise(() => undefined));
    renderView();
    fireEvent.click(await screen.findByRole("radio", { name: v.outcomes.NEEDS_CHANGES }));
    fireEvent.click(await screen.findByRole("checkbox", { name: v.changeReasons.PHOTO_NOT_ACCEPTED }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Living room, photo 2" }));
    fireEvent.click(screen.getByRole("button", { name: v.decision.submit }));
    await waitFor(() => expect(decideListingRevision).toHaveBeenCalledTimes(1));
    expect(vi.mocked(decideListingRevision).mock.calls[0]?.[2]).toMatchObject({ changeReasons: ["PHOTO_NOT_ACCEPTED"], notAcceptedPhotoIds: ["P2"] });
    expect(getListingRevisionPhotos).toHaveBeenCalledTimes(1);
  });

  it("revisionReviewView_photoRetry_onlyTheListRead: 'Try again' of the photos reads the photo list alone; no other read of the page runs again", async () => {
    vi.mocked(getListingRevisionPhotos)
      .mockResolvedValueOnce({ ok: false, kind: "network" })
      .mockResolvedValueOnce(listOf("P1"));
    renderView();
    await screen.findByRole("region", { name: "Photos" });
    await waitFor(() => expect(openNames("Photos")).toEqual(["Try again"]));
    fireEvent.click(within(region("Photos")).getByRole("button"));
    await waitFor(() => expect(openNames("Photos")).toEqual(["Open photo 1"]));
    const readsOf = [getListingRevisionPhotos, getListingRevisionReview, getListingRevision, getListingRevisionLiveDifference, getListingTakedownMarks, getListingEarlierListings];
    expect(readsOf.map((read) => vi.mocked(read as () => unknown).mock.calls.length)).toEqual([2, 1, 1, 1, 1, 1]);
  });
});
