// Pinned before listing-publish E06-S9 (spec section 8.2); only its section 8.3 edits change it.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";

import { type PhotoListRead, photosModel } from "../lib/photo-model";
import { type DecisionFormValues, EMPTY_DECISION_FORM } from "../lib/review-decision-form";
import type { ReviewDecisionOutcome } from "../lib/review-decision-flow";
import type { ListingPhotoItem, ListingRevisionChange, ListingRevisionPhotos } from "../types";

// The edge only: the decision call, so no request leaves the test.
vi.mock("../services/review-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/review-api")>()),
  decideListingRevision: vi.fn(),
}));

import { decideListingRevision } from "../services/review-api";

import { ReviewDecisionForm, type TakedownMarks } from "./review-decision-form";

const v = en.ListingPublish.review;
const d = v.decision;
const LISTING_ID = "01JG000000000000000000000L";
const CHECKLIST = [
  "CONTENT_MATCHES_UNIT",
  "PHOTOS_FOLLOW_RULES",
  "TEXT_FOLLOWS_RULES",
  "TERMS_MATCH_AGREEMENT",
  "NO_FRAUD_SIGNS",
  "AGREEMENT_END_AND_RIGHT",
  "EARLIER_LISTINGS_CHECKED",
];
const CHECK_TEXTS = CHECKLIST.map((code) => v.checks[code as keyof typeof v.checks]);

/** The revision's photos as the page read them: P1, P2 and so on, of these spaces. */
function photosOf(...spaces: ListingPhotoItem["spaceLabel"][]): PhotoListRead {
  const photos = spaces.map((spaceLabel, index): ListingPhotoItem => ({
    photoId: `P${index + 1}`,
    status: "READY",
    rejectionReason: null,
    processingDelayed: false,
    spaceLabel,
    caption: null,
    capturedOn: "2026-11-20",
    photographerId: "S1",
    photographerName: null,
    addedAt: "2026-11-20T03:00:00Z",
    uploadDeadline: null,
    sizeBytes: 4,
    cover: false,
  }));
  const consent = { interior: true, exterior: true, advertisingAllowed: true };
  const data: ListingRevisionPhotos = { revisionNo: 2, photos, consent, limit: 20, mayUpload: false, intakePaused: false, servingEnabled: true };
  return readOf(photosModel({ ok: true, status: 200, replayed: false, data }));
}
const readOf = (model: PhotoListRead["model"]): PhotoListRead => ({ model, outdated: false, retry: "none", onRetry: () => undefined });

const DECIDED: ApiResult<ListingRevisionChange> = {
  ok: true,
  status: 200,
  replayed: false,
  data: { listingId: LISTING_ID, revisionNo: 2, status: "NEEDS_CHANGES", dataVersion: 10 },
};
const http = (status: number, code: string, fields: string[] = []): ApiResult<ListingRevisionChange> => ({
  ok: false,
  kind: "http",
  status,
  code,
  fieldErrors: fields.map((field) => ({ field, message: "Fixed server message." })),
});

/** A promise with its resolver, to hold an answer until the test lets it go. */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

/** The page's part: it holds the values, so they would survive a re-read. */
function Harness({ termsMatch, photos, onOutcome }: { termsMatch: string; photos?: PhotoListRead; onOutcome: (outcome: ReviewDecisionOutcome) => void }) {
  const [values, setValues] = useState<DecisionFormValues>(EMPTY_DECISION_FORM);
  return (
    <ReviewDecisionForm
      listingId={LISTING_ID}
      revisionNo={2}
      dataVersion={9}
      checklist={CHECKLIST}
      termsMatch={termsMatch}
      values={values}
      onValues={setValues}
      held={false}
      onOutcome={onOutcome}
      photos={photos}
    />
  );
}

function renderForm(termsMatch = "IN_EFFECT", photos?: PhotoListRead) {
  const onOutcome = vi.fn<(outcome: ReviewDecisionOutcome) => void>();
  const page = (read?: PhotoListRead) => (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <Harness termsMatch={termsMatch} photos={read} onOutcome={onOutcome} />
    </NextIntlClientProvider>
  );
  const view = render(page(photos));
  return { ...view, onOutcome, photosBecome: (next: PhotoListRead) => view.rerender(page(next)) };
}

const group = (name: string) => screen.queryByRole("group", { name });
const choose = (outcome: string) => fireEvent.click(within(group(d.outcome) as HTMLElement).getByRole("radio", { name: outcome }));
const submitButton = () => screen.getByRole("button", { name: d.submit }) as HTMLButtonElement;
const tickAll = (texts: string[]) => texts.forEach((text) => fireEvent.click(screen.getByRole("checkbox", { name: text })));
const typeNote = (note: string) => fireEvent.change(screen.getByRole("textbox", { name: d.note }), { target: { value: note } });

describe("ReviewDecisionForm (listing-publish US-4 AC-3, spec section 6, E06S4-D6, P10, P13)", () => {
  beforeEach(() => {
    vi.mocked(decideListingRevision).mockReset();
  });

  it("reviewDecisionForm_threeOutcomes_fieldsShown: the three decisions; Approve shows the seven checks, Return the reasons and the note with its counter, Reject the groups and the note", () => {
    renderForm("IN_EFFECT", photosOf("LIVING_ROOM"));

    expect(within(group(d.outcome) as HTMLElement).getAllByRole("radio").map((radio) => radio.closest("label")?.textContent)).toEqual([
      v.outcomes.APPROVED,
      v.outcomes.NEEDS_CHANGES,
      v.outcomes.REJECTED,
    ]);
    expect(group(d.checks)).toBeNull();
    expect(screen.queryByRole("textbox", { name: d.note })).toBeNull();
    expect(submitButton().disabled).toBe(true);

    choose(v.outcomes.APPROVED);
    expect(within(group(d.checks) as HTMLElement).getAllByRole("checkbox").map((box) => box.closest("label")?.textContent)).toEqual(CHECK_TEXTS);
    expect(screen.queryByRole("textbox", { name: d.note })).toBeNull();

    choose(v.outcomes.NEEDS_CHANGES);
    expect(group(d.checks)).toBeNull();
    expect(within(group(d.changeReasons) as HTMLElement).getAllByRole("checkbox").map((box) => box.closest("label")?.textContent)).toEqual([
      v.changeReasons.CONTENT_MISMATCH,
      v.changeReasons.PHOTO_NOT_ACCEPTED,
      v.changeReasons.PHOTO_OUTSIDE_CONSENT,
      v.changeReasons.TEXT_RULE_VIOLATION,
      v.changeReasons.MISSING_INFORMATION,
      v.changeReasons.TERMS_MISMATCH,
      v.changeReasons.OTHER,
    ]);
    typeNote("Thiếu diện tích.");
    expect(screen.getByText("16 / 1,000")).toBeTruthy();

    choose(v.outcomes.REJECTED);
    expect(group(d.changeReasons)).toBeNull();
    expect(within(group(d.rejectionGroup) as HTMLElement).getAllByRole("radio").map((radio) => radio.closest("label")?.textContent)).toEqual([
      v.rejectionGroups.SUSPECTED_FRAUD,
      v.rejectionGroups.WRONG_UNIT,
      v.rejectionGroups.SERIOUS_VIOLATION,
      v.rejectionGroups.OTHER,
    ]);
    // The note typed for the return is still there.
    expect((screen.getByRole("textbox", { name: d.note }) as HTMLTextAreaElement).value).toBe("Thiếu diện tích.");
    expect(submitButton().disabled).toBe(false);
  });

  it("reviewDecisionForm_approveDisabledUntilAllTickedAndWhileTermsNone: Approve is sent only with all seven checks ticked, and never while the terms equal no version", () => {
    const view = renderForm();
    choose(v.outcomes.APPROVED);
    expect(submitButton().disabled).toBe(true);
    tickAll(CHECK_TEXTS.slice(0, 6));
    expect(submitButton().disabled).toBe(true);
    tickAll(CHECK_TEXTS.slice(6));
    expect(submitButton().disabled).toBe(false);
    fireEvent.click(screen.getByRole("checkbox", { name: CHECK_TEXTS[2] }));
    expect(submitButton().disabled).toBe(true);
    view.unmount();

    renderForm("NONE");
    choose(v.outcomes.APPROVED);
    tickAll(CHECK_TEXTS);
    expect(submitButton().disabled).toBe(true);
    // A return stays possible: the reviewer can return it with TERMS_MISMATCH (RV-7).
    choose(v.outcomes.NEEDS_CHANGES);
    expect(submitButton().disabled).toBe(false);
  });

  it("reviewDecisionForm_answers_sentenceByCode: each answer shows its one sentence, the reasons of a 403 REVIEWER_NOT_INDEPENDENT under it, and reaches the page", async () => {
    const rows: [ApiResult<ListingRevisionChange>, string[], ReviewDecisionOutcome["kind"]][] = [
      [http(400, "VALIDATION_FAILED", ["note"]), [d.answers.noteInvalid], "refused"],
      [http(403, "FORBIDDEN"), [d.answers.forbidden], "refused"],
      [http(403, "REVIEWER_NOT_INDEPENDENT", ["reasons.AUTHOR"]), [d.answers.notIndependent, v.ineligible.AUTHOR], "reread"],
      [http(404, "NOT_FOUND"), [d.answers.notFound], "refused"],
      [http(409, "CONCURRENT_MODIFICATION"), [d.answers.concurrent], "reread"],
      [http(409, "REVISION_TERMS_MISMATCH"), [d.answers.termsMismatch], "reread"],
      [http(409, "REVISION_NOT_PENDING"), [d.answers.notPending], "reread"],
      [http(409, "LISTING_ARCHIVED"), [d.answers.archived], "reread"],
      [http(503, "CHANGE_IN_PROGRESS"), [en.ListingPublish.unsure.busy], "refused"],
      [http(500, "INTERNAL_ERROR"), [en.ListingPublish.unsure.unknown], "reread"],
    ];
    for (const [result, texts, kind] of rows) {
      vi.mocked(decideListingRevision).mockResolvedValueOnce(result);
      const { onOutcome, unmount } = renderForm();
      choose(v.outcomes.REJECTED);
      fireEvent.click(screen.getByRole("radio", { name: v.rejectionGroups.WRONG_UNIT }));
      typeNote("Sai căn.");
      fireEvent.click(submitButton());
      const alert = await screen.findByRole("alert");
      expect([alert.querySelector("p")?.textContent, ...Array.from(alert.querySelectorAll("li"), (item) => item.textContent)]).toEqual(texts);
      expect(onOutcome).toHaveBeenCalledTimes(1);
      expect(onOutcome.mock.calls[0]?.[0].kind).toBe(kind);
      // The values stay as chosen after an answer.
      expect((screen.getByRole("radio", { name: v.rejectionGroups.WRONG_UNIT }) as HTMLInputElement).checked).toBe(true);
      unmount();
    }

    vi.mocked(decideListingRevision).mockResolvedValueOnce(DECIDED);
    const { onOutcome } = renderForm();
    choose(v.outcomes.NEEDS_CHANGES);
    fireEvent.click(screen.getByRole("checkbox", { name: v.changeReasons.MISSING_INFORMATION }));
    typeNote("Thiếu diện tích.");
    fireEvent.click(submitButton());
    await waitFor(() => expect(onOutcome).toHaveBeenCalledWith({ kind: "decided" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(decideListingRevision).toHaveBeenLastCalledWith(LISTING_ID, 2, {
      dataVersion: 9,
      outcome: "NEEDS_CHANGES",
      changeReasons: ["MISSING_INFORMATION"],
      note: "Thiếu diện tích.",
    });
  });

  it("reviewDecisionForm_doubleClick_oneRequest: a second press while the decision is sent sends nothing", async () => {
    const answer = deferred<ApiResult<ListingRevisionChange>>();
    vi.mocked(decideListingRevision).mockReturnValueOnce(answer.promise);
    const { onOutcome } = renderForm();
    choose(v.outcomes.APPROVED);
    tickAll(CHECK_TEXTS);

    const form = submitButton().form as HTMLFormElement;
    fireEvent.click(submitButton());
    fireEvent.click(submitButton());
    fireEvent.submit(form);
    await waitFor(() => expect(submitButton().disabled).toBe(true));
    expect(decideListingRevision).toHaveBeenCalledTimes(1);
    expect(decideListingRevision).toHaveBeenCalledWith(LISTING_ID, 2, { dataVersion: 9, outcome: "APPROVED", checks: CHECKLIST });

    await act(async () => answer.resolve(DECIDED));
    await waitFor(() => expect(onOutcome).toHaveBeenCalledTimes(1));
    expect(decideListingRevision).toHaveBeenCalledTimes(1);
  });

  it("reviewDecisionForm_returnWithoutReason_serverSentence: a return without a reason is sent as it is, and the server's 400 decisionMatchesOutcome reads its sentence", async () => {
    vi.mocked(decideListingRevision).mockResolvedValueOnce(http(400, "VALIDATION_FAILED", ["decisionMatchesOutcome"]));
    renderForm();
    choose(v.outcomes.NEEDS_CHANGES);
    typeNote("Thiếu diện tích.");
    expect(submitButton().disabled).toBe(false);
    fireEvent.click(submitButton());

    expect((await screen.findByRole("alert")).textContent).toBe(d.answers.decisionIncomplete);
    expect(decideListingRevision).toHaveBeenCalledWith(LISTING_ID, 2, {
      dataVersion: 9,
      outcome: "NEEDS_CHANGES",
      changeReasons: [],
      note: "Thiếu diện tích.",
    });
  });
});

describe("ReviewDecisionForm and the checklist the review read returns (SV-413, E06S13-D14)", () => {
  const FIVE = ["CONTENT_MATCHES_UNIT", "TEXT_FOLLOWS_RULES", "TERMS_MATCH_AGREEMENT", "NO_FRAUD_SIGNS", "AGREEMENT_END_AND_RIGHT"];
  const FIVE_TEXTS = FIVE.map((code) => v.checks[code as keyof typeof v.checks]);
  const SEVEN = [...FIVE, "PHOTOS_FOLLOW_RULES", "EARLIER_LISTINGS_CHECKED"];
  const SEVEN_TEXTS = [
    ...FIVE_TEXTS,
    "The photos follow the photo rules: nothing they may not show, the right space label, and exterior photos only with consent.",
    "The unit's earlier listings and their takedowns were checked.",
  ];

  /** The page's part: it holds the values while the checklist is the one of its latest read. */
  function ChecklistHarness({ checklist }: { checklist: readonly string[] }) {
    const [values, setValues] = useState<DecisionFormValues>(EMPTY_DECISION_FORM);
    return (
      <ReviewDecisionForm
        listingId={LISTING_ID}
        revisionNo={2}
        dataVersion={9}
        checklist={checklist}
        termsMatch="IN_EFFECT"
        values={values}
        onValues={setValues}
        held={false}
        onOutcome={() => undefined}
      />
    );
  }

  const page = (checklist: readonly string[]) => (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <ChecklistHarness checklist={checklist} />
    </NextIntlClientProvider>
  );

  const boxLabels = () =>
    within(group(d.checks) as HTMLElement)
      .getAllByRole("checkbox")
      .map((box) => box.closest("label")?.textContent);

  beforeEach(() => {
    vi.mocked(decideListingRevision).mockReset();
  });

  it.each([
    { name: "five", checklist: FIVE, texts: FIVE_TEXTS },
    { name: "seven", checklist: SEVEN, texts: SEVEN_TEXTS },
    { name: "a code this UI has no sentence for", checklist: [...FIVE, "A_LATER_CHECK"], texts: [...FIVE_TEXTS, v.checks.unknown] },
  ])("reviewDecisionForm_checklist_everyCodeShownTickedAndSent ($name): a box for each code, Approve waits for all of them, and sends exactly them", async ({ checklist, texts }) => {
    vi.mocked(decideListingRevision).mockResolvedValueOnce(DECIDED);
    render(page(checklist));
    choose(v.outcomes.APPROVED);
    expect(boxLabels()).toEqual(texts);

    tickAll(texts.slice(0, -1));
    expect(submitButton().disabled).toBe(true);
    tickAll(texts.slice(-1));
    expect(submitButton().disabled).toBe(false);
    fireEvent.click(submitButton());

    await waitFor(() => expect(decideListingRevision).toHaveBeenCalledWith(LISTING_ID, 2, { dataVersion: 9, outcome: "APPROVED", checks: checklist }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("reviewDecisionForm_checklistShrinks_onlyShownCodesSent: a tick whose box a later read no longer shows is not sent", async () => {
    vi.mocked(decideListingRevision).mockResolvedValueOnce(DECIDED);
    const view = render(page(SEVEN));
    choose(v.outcomes.APPROVED);
    tickAll(SEVEN_TEXTS);
    view.rerender(page(FIVE));
    expect(boxLabels()).toEqual(FIVE_TEXTS);

    fireEvent.click(submitButton());
    await waitFor(() => expect(decideListingRevision).toHaveBeenCalledWith(LISTING_ID, 2, { dataVersion: 9, outcome: "APPROVED", checks: FIVE }));
  });

  it("reviewDecisionForm_checklistGrows_newBoxesWait: a later read with more codes keeps the ticks, and Approve waits for the new boxes", async () => {
    vi.mocked(decideListingRevision).mockResolvedValueOnce(DECIDED);
    const view = render(page(FIVE));
    choose(v.outcomes.APPROVED);
    tickAll(FIVE_TEXTS);
    expect(submitButton().disabled).toBe(false);

    view.rerender(page(SEVEN));
    expect(boxLabels()).toEqual(SEVEN_TEXTS);
    const ticked = within(group(d.checks) as HTMLElement).getAllByRole("checkbox").map((box) => (box as HTMLInputElement).checked);
    expect(ticked).toEqual([true, true, true, true, true, false, false]);
    expect(submitButton().disabled).toBe(true);

    tickAll(SEVEN_TEXTS.slice(5));
    fireEvent.click(submitButton());
    await waitFor(() => expect(decideListingRevision).toHaveBeenCalledWith(LISTING_ID, 2, { dataVersion: 9, outcome: "APPROVED", checks: SEVEN }));
  });

  it("reviewDecisionForm_checklistAboveBound_nothingSentOneSentence: more than 20 codes send nothing, and the form says to reload", async () => {
    render(page(Array.from({ length: 21 }, (_, index) => `CHECK_${index + 1}`)));
    choose(v.outcomes.APPROVED);
    within(group(d.checks) as HTMLElement).getAllByRole("checkbox").forEach((box) => fireEvent.click(box));
    fireEvent.click(submitButton());

    expect((await screen.findByRole("alert")).textContent).toBe(d.answers.invalid);
    expect(decideListingRevision).not.toHaveBeenCalled();
  });

  it("reviewDecisionForm_noteOverBoundPressed_fieldErrorOnly: a press with a note above 1,000 characters sends nothing and says so under the note, not in the sentence for the whole form", async () => {
    render(page(FIVE));
    choose(v.outcomes.NEEDS_CHANGES);
    typeNote("a".repeat(1001));
    fireEvent.click(submitButton());

    expect(await screen.findByText(d.answers.noteInvalid)).toBeTruthy();
    expect(screen.queryByText(d.answers.invalid)).toBeNull();
    expect(decideListingRevision).not.toHaveBeenCalled();
  });
});

describe("ReviewDecisionForm and the photos (listing-publish E06-S13, US-4 AC-3, spec section 6, E06S13-P20, P21, S13-AC-12)", () => {
  const REASON = v.changeReasons.PHOTO_NOT_ACCEPTED;
  const OTHERS = Object.entries(v.changeReasons).filter(([code]) => code !== "PHOTO_NOT_ACCEPTED" && code !== "unknown");
  const WHICH = "Which photos are not accepted?";
  const NONE_CHOSEN = "Choose at least one photo.";
  const HINT = 'If only the label, the day or the caption is wrong, choose "Information is missing." or "Other" and say it in the note.';
  const box = (name: string) => screen.queryByRole("checkbox", { name }) as HTMLInputElement | null;
  const press = (name: string) => fireEvent.click(box(name) as HTMLInputElement);
  /** The texts a control is described by, in order. */
  const describedByTexts = (control: HTMLElement | null) =>
    (control?.getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent);
  /** The boxes under "Which photos are not accepted?", each with whether it is ticked; null with no such group. */
  const photoBoxes = () => {
    const photos = group(WHICH);
    return photos === null
      ? null
      : within(photos)
          .getAllByRole("checkbox")
          .map((choice) => `${choice.closest("label")?.textContent}${(choice as HTMLInputElement).checked ? " ticked" : ""}`);
  };

  beforeEach(() => {
    vi.mocked(decideListingRevision).mockReset();
  });

  it("reviewDecisionForm_photoNotAccepted_oneCheckboxPerPhotoWaitsForOne: the reason is offered with its hint; ticked, it asks which photos, one box for each, and the return waits until one is chosen and names it", async () => {
    vi.mocked(decideListingRevision).mockResolvedValueOnce(DECIDED);
    renderForm("IN_EFFECT", photosOf("LIVING_ROOM", "KITCHEN"));
    choose(v.outcomes.NEEDS_CHANGES);
    typeNote("Ảnh bếp mờ.");
    expect([box(REASON)?.disabled, describedByTexts(box(REASON)), photoBoxes()]).toEqual([false, [HINT], null]);

    press(REASON);
    expect(photoBoxes()).toEqual(["Living room, photo 1", "Kitchen, photo 2"]);
    expect([describedByTexts(group(WHICH)), submitButton().disabled]).toEqual([[NONE_CHOSEN], true]);
    press("Kitchen, photo 2");
    expect(photoBoxes()).toEqual(["Living room, photo 1", "Kitchen, photo 2 ticked"]);
    expect([screen.queryByText(NONE_CHOSEN), submitButton().disabled]).toEqual([null, false]);
    press("Kitchen, photo 2");
    expect([screen.queryByText(NONE_CHOSEN) === null, submitButton().disabled]).toEqual([false, true]);
    press("Kitchen, photo 2");
    fireEvent.click(submitButton());
    await waitFor(() => expect(decideListingRevision).toHaveBeenCalledTimes(1));
    expect(vi.mocked(decideListingRevision).mock.calls[0]?.[2]).toStrictEqual({
      dataVersion: 9,
      outcome: "NEEDS_CHANGES",
      changeReasons: ["PHOTO_NOT_ACCEPTED"],
      note: "Ảnh bếp mờ.",
      notAcceptedPhotoIds: ["P2"],
    });
  });

  it("reviewDecisionForm_noPhotos_reasonNotOffered: with no list, an empty one or a session answer the other six reasons are offered and 'Photo not accepted' is not", () => {
    for (const photos of [undefined, photosOf(), readOf({ kind: "hidden" })]) {
      const { unmount } = renderForm("IN_EFFECT", photos);
      choose(v.outcomes.NEEDS_CHANGES);
      const reasons = within(group(d.changeReasons) as HTMLElement).getAllByRole("checkbox");
      expect(reasons.map((choice) => choice.closest("label")?.textContent).sort()).toEqual(OTHERS.map(([, text]) => text).sort());
      expect(screen.queryByText(HINT)).toBeNull();
      unmount();
    }
  });

  it("reviewDecisionForm_listLoadingOrFailed_reasonDisabledOthersWork: before the list answers, and after it failed, the reason cannot be ticked and says why in a plain line, with no button of its own; the other reasons, the approval and the rejection work", async () => {
    for (const [model, line] of [
      [null, "Loading the photos…"],
      [{ kind: "error" }, "The photos could not be loaded."],
    ] as const) {
      vi.mocked(decideListingRevision).mockReset().mockResolvedValue(DECIDED);
      const { unmount, onOutcome } = renderForm("IN_EFFECT", readOf(model));
      choose(v.outcomes.NEEDS_CHANGES);
      expect([box(REASON)?.disabled, describedByTexts(box(REASON))]).toEqual([true, [HINT, line]]);
      expect(["status", "alert"].map((role) => screen.queryByRole(role))).toEqual([null, null]);
      expect(screen.getAllByRole("button")).toEqual([submitButton()]);
      expect(OTHERS.map(([, text]) => box(text)?.disabled)).toEqual([false, false, false, false, false, false]);

      choose(v.outcomes.APPROVED);
      tickAll(CHECK_TEXTS);
      expect(submitButton().disabled).toBe(false);
      choose(v.outcomes.REJECTED);
      expect(submitButton().disabled).toBe(false);
      choose(v.outcomes.NEEDS_CHANGES);
      press(v.changeReasons.PHOTO_OUTSIDE_CONSENT);
      typeNote("Chưa có đồng ý.");
      fireEvent.click(submitButton());
      await waitFor(() => expect(onOutcome).toHaveBeenCalledTimes(1));
      expect(vi.mocked(decideListingRevision).mock.calls[0]?.[2]).toStrictEqual({
        dataVersion: 9,
        outcome: "NEEDS_CHANGES",
        changeReasons: ["PHOTO_OUTSIDE_CONSENT"],
        note: "Chưa có đồng ý.",
      });
      unmount();
    }
  });

  it("reviewDecisionForm_chosenPhotoLeavesTheList_notSentAndWaits: a chosen photo that a later list no longer holds is not sent; when it was the only one the return waits for another", async () => {
    vi.mocked(decideListingRevision).mockResolvedValueOnce(DECIDED);
    const { photosBecome } = renderForm("IN_EFFECT", photosOf("LIVING_ROOM", "KITCHEN"));
    choose(v.outcomes.NEEDS_CHANGES);
    press(REASON);
    press("Kitchen, photo 2");
    expect(submitButton().disabled).toBe(false);

    photosBecome(photosOf("LIVING_ROOM"));
    expect(photoBoxes()).toEqual(["Living room, photo 1"]);
    expect([screen.queryByText(NONE_CHOSEN) === null, submitButton().disabled]).toEqual([false, true]);
    press("Living room, photo 1");
    fireEvent.click(submitButton());
    await waitFor(() => expect(decideListingRevision).toHaveBeenCalledTimes(1));
    expect(vi.mocked(decideListingRevision).mock.calls[0]?.[2]).toMatchObject({ changeReasons: ["PHOTO_NOT_ACCEPTED"], notAcceptedPhotoIds: ["P1"] });
  });

  it("reviewDecisionForm_photoNotInRevision_sentenceValuesStay: a 422 PHOTO_NOT_IN_REVISION shows its sentence, and the reason, the photo and the note stay as chosen", async () => {
    vi.mocked(decideListingRevision).mockResolvedValueOnce(http(422, "PHOTO_NOT_IN_REVISION"));
    const { onOutcome } = renderForm("IN_EFFECT", photosOf("LIVING_ROOM"));
    choose(v.outcomes.NEEDS_CHANGES);
    press(REASON);
    press("Living room, photo 1");
    typeNote("Ảnh mờ.");
    fireEvent.click(submitButton());

    expect((await screen.findByRole("alert")).textContent).toBe("A photo you named is not in this revision. Reload the page and choose again.");
    expect(onOutcome.mock.calls[0]?.[0].kind).toBe("refused");
    expect([box(REASON)?.checked, photoBoxes()]).toEqual([true, ["Living room, photo 1 ticked"]]);
    expect((screen.getByRole("textbox", { name: d.note }) as HTMLTextAreaElement).value).toBe("Ảnh mờ.");
    expect(submitButton().disabled).toBe(false);
  });
});

describe("ReviewDecisionForm and the takedown marks (listing-publish E06-S9, US-4 AC-7, spec section 6, E06S9-D11, D14, SU-8)", () => {
  const MARKS: TakedownMarks = {
    count: 2,
    lines: [
      { code: "TD-7K2M-9QXP", reasonKey: "stops.takedownReasons.COMPLAINT", note: "Hàng xóm phản ánh.", takenDownAt: "2026-11-29T09:00:00Z", by: { key: "takedownMarks.byStaff" } },
      {
        code: "TD-8P2Q-R4ST",
        reasonKey: "stops.takedownReasons.SUSPECTED_FRAUD",
        note: "<b>x</b>",
        takenDownAt: "2026-11-29T10:00:00Z",
        by: { key: "takedownMarks.byName", values: { name: "Lê Văn Bình" } },
      },
    ],
  };

  /** The page's part, with the marks the page read. */
  function MarkedHarness({ marks, onOutcome }: { marks: TakedownMarks; onOutcome: (outcome: ReviewDecisionOutcome) => void }) {
    const [values, setValues] = useState<DecisionFormValues>(EMPTY_DECISION_FORM);
    return (
      <ReviewDecisionForm
        listingId={LISTING_ID}
        revisionNo={2}
        dataVersion={9}
        checklist={CHECKLIST}
        termsMatch="IN_EFFECT"
        values={values}
        onValues={setValues}
        held={false}
        onOutcome={onOutcome}
        marks={marks}
      />
    );
  }

  function renderMarked(marks: TakedownMarks = MARKS) {
    const onOutcome = vi.fn<(outcome: ReviewDecisionOutcome) => void>();
    const view = render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
        <MarkedHarness marks={marks} onOutcome={onOutcome} />
      </NextIntlClientProvider>,
    );
    return { ...view, onOutcome };
  }

  const handlingBox = () => screen.queryByRole("textbox", { name: d.handlingNote }) as HTMLTextAreaElement | null;

  beforeEach(() => {
    vi.mocked(decideListingRevision).mockReset();
  });

  it("reviewDecisionForm_marks_handlingFieldOnlyForApprove: with marks, 'Handling reason' shows for Approve only, with the marks' lines above it as text; without marks it never shows", () => {
    const view = renderMarked();
    expect(handlingBox()).toBeNull();
    choose(v.outcomes.APPROVED);
    const box = handlingBox() as HTMLTextAreaElement;
    expect(box).not.toBeNull();
    expect(box.getAttribute("aria-required")).toBe("true");
    const lines = within(screen.getByRole("list", { name: d.handlingNoteMarks })).getAllByRole("listitem");
    expect(lines.length).toBe(2);
    expect(within(lines[0]!).getByText(/^TD-7K2M-9QXP · Complaint · Nov 29, 2026, 4:00\sPM · by a staff member$/)).toBeTruthy();
    expect(within(lines[1]!).getByText(/^TD-8P2Q-R4ST · Suspected fraud · Nov 29, 2026, 5:00\sPM · by Lê Văn Bình$/)).toBeTruthy();
    expect(within(lines[1]!).getByText("<b>x</b>")).toBeTruthy();
    expect(view.container.querySelector("b")).toBeNull();
    expect(Boolean(screen.getByRole("list", { name: d.handlingNoteMarks }).compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(screen.getByText("0 / 1,000")).toBeTruthy();

    choose(v.outcomes.NEEDS_CHANGES);
    expect(handlingBox()).toBeNull();
    choose(v.outcomes.REJECTED);
    expect(handlingBox()).toBeNull();
    view.unmount();

    renderMarked({ count: 0, lines: [] });
    choose(v.outcomes.APPROVED);
    expect(handlingBox()).toBeNull();
    expect(screen.queryByRole("list", { name: d.handlingNoteMarks })).toBeNull();
  });

  it("reviewDecisionForm_marks_approveWaitsForTheReason: with marks, Approve stays disabled until the reason is written, and sends it; a return sends no reason", async () => {
    vi.mocked(decideListingRevision).mockResolvedValueOnce(DECIDED).mockResolvedValueOnce(DECIDED);
    const { onOutcome, unmount } = renderMarked();
    choose(v.outcomes.APPROVED);
    tickAll(CHECK_TEXTS);
    expect(submitButton().disabled).toBe(true);
    fireEvent.change(handlingBox() as HTMLTextAreaElement, { target: { value: "  \n " } });
    expect(submitButton().disabled).toBe(true);
    fireEvent.change(handlingBox() as HTMLTextAreaElement, { target: { value: "Đã kiểm tra với chủ nhà." } });
    expect(submitButton().disabled).toBe(false);
    fireEvent.click(submitButton());
    await waitFor(() => expect(onOutcome).toHaveBeenCalledWith({ kind: "decided" }));
    expect(decideListingRevision).toHaveBeenLastCalledWith(LISTING_ID, 2, {
      dataVersion: 9,
      outcome: "APPROVED",
      checks: CHECKLIST,
      handlingNote: "Đã kiểm tra với chủ nhà.",
    });
    unmount();

    const second = renderMarked();
    choose(v.outcomes.APPROVED);
    fireEvent.change(handlingBox() as HTMLTextAreaElement, { target: { value: "Đã kiểm tra." } });
    choose(v.outcomes.NEEDS_CHANGES);
    fireEvent.click(screen.getByRole("checkbox", { name: v.changeReasons.MISSING_INFORMATION }));
    typeNote("Thiếu diện tích.");
    fireEvent.click(submitButton());
    await waitFor(() => expect(second.onOutcome).toHaveBeenCalledWith({ kind: "decided" }));
    expect(decideListingRevision).toHaveBeenLastCalledWith(LISTING_ID, 2, {
      dataVersion: 9,
      outcome: "NEEDS_CHANGES",
      changeReasons: ["MISSING_INFORMATION"],
      note: "Thiếu diện tích.",
    });
  });

  it("reviewDecisionForm_handlingAnswers_refusalAndField: a 409 TAKEDOWN_HANDLING_MISMATCH shows its sentence and keeps the reason typed; a 400 handlingNote entry shows under the field", async () => {
    vi.mocked(decideListingRevision).mockResolvedValueOnce(http(409, "TAKEDOWN_HANDLING_MISMATCH", ["handlingNote.REQUIRED"]));
    const first = renderMarked();
    choose(v.outcomes.APPROVED);
    tickAll(CHECK_TEXTS);
    fireEvent.change(handlingBox() as HTMLTextAreaElement, { target: { value: "Đã kiểm tra." } });
    fireEvent.click(submitButton());
    expect((await screen.findByRole("alert")).textContent).toBe(v.handlingMismatch);
    expect(first.onOutcome.mock.calls[0]?.[0].kind).toBe("reread");
    expect((handlingBox() as HTMLTextAreaElement).value).toBe("Đã kiểm tra.");
    first.unmount();

    vi.mocked(decideListingRevision).mockResolvedValueOnce(http(400, "VALIDATION_FAILED", ["handlingNote"]));
    renderMarked();
    choose(v.outcomes.APPROVED);
    tickAll(CHECK_TEXTS);
    fireEvent.change(handlingBox() as HTMLTextAreaElement, { target: { value: "Đã kiểm tra." } });
    fireEvent.click(submitButton());
    expect(await screen.findByText(d.answers.handlingNoteInvalid)).toBeTruthy();
    expect(screen.queryByText(d.answers.invalid)).toBeNull();
  });

  it("reviewDecisionForm_noteOverBound_fieldErrorOnBlur: leaving the note, or the handling reason, with more than 1,000 characters shows its error under the field and sends nothing", () => {
    const tooLong = "a".repeat(1001);
    const messageOf = (field: HTMLElement) => document.getElementById(field.getAttribute("aria-describedby") ?? "")?.textContent;

    const returned = renderMarked();
    choose(v.outcomes.NEEDS_CHANGES);
    typeNote(tooLong);
    const note = screen.getByRole("textbox", { name: d.note });
    expect(note.getAttribute("aria-invalid")).toBeNull();
    fireEvent.blur(note);
    expect(messageOf(note)).toBe(d.answers.noteInvalid);
    expect(note.getAttribute("aria-invalid")).toBe("true");
    returned.unmount();

    renderMarked();
    choose(v.outcomes.APPROVED);
    const handling = handlingBox() as HTMLTextAreaElement;
    fireEvent.change(handling, { target: { value: tooLong } });
    expect(handling.getAttribute("aria-invalid")).toBeNull();
    fireEvent.blur(handling);
    expect(messageOf(handling)).toBe(d.answers.handlingNoteInvalid);
    expect(handling.getAttribute("aria-invalid")).toBe("true");

    expect(decideListingRevision).not.toHaveBeenCalled();
  });
});
