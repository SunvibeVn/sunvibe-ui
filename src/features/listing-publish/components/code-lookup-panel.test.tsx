import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { Activity } from "react";
import { describe, expect, it, type Mock, vi } from "vitest";

import type { ApiResult } from "@/features/auth/client";
import en from "@/i18n/messages/en.json";
import { containsSeparatedPhoneNumber } from "@/lib/text/phone-in-text";

import type { ListingCodeLookup, ListingCodeLookupListing } from "../types";

import { CodeLookupPanel } from "./code-lookup-panel";

// The texts of spec 5.2, verbatim (LK-12), and the reused labels of the namespace.
const TITLE = "Find a listing by code";
const LABEL = "Listing code or link";
const HINT = "Type the code a caller reads out, with or without TD, dashes or spaces, or paste the listing's public link.";
const FIND = "Find";
const RUNNING = "Looking up the code…";
const FAILED = "The lookup failed. Press Find to try again.";
const NO_MATCH_TEXT = "No listing matches this code.";
const OWNER_REQUEST_TEXT = "This is an owner request code. Look it up in the owner lead queue.";
const INTERNAL = "The state, the reasons and the assigned Sale are for staff only. Never tell them to a caller.";
const LINES_TITLE = "Which line to use";
const READ_BACK =
  "Use the read-back: read back the code, the type and the ward of this listing, then say only what its public page says. Quote a price only with its fee sentence.";
const CHANNEL_LINE =
  "Use the general channel line: read back only the code you typed. Do not say the type, the ward, the state, a reason, the history, that the listing existed, or the Sale's name or number.";
const IF_REPORTED =
  "If the caller reports a problem, use the caller confirmation, the same in every case. If they suspect a scam or someone asked them for money, add the no-transfer reminder. Record nothing about the caller or what they report.";
const EXACT_WORDS = "Say each line in the exact words of the operations document. Do not translate from this screen.";
const PHONE_SENTENCE = "This looks like a phone number. Type the listing code, or paste the listing's public link.";

/** The letters of messages.test.ts (`VIETNAMESE_LETTER`), copied: none may stand in the marks block (LK-17). */
const VIETNAMESE_LETTER = /[ăâđêôơưàáạảãằắặẳẵầấậẩẫèéẹẻẽềếệểễìíịỉĩòóọỏõồốộổỗờớợởỡùúụủũừứựửữỳýỵỷỹ]/i;

type Lookup = (code: string) => Promise<ApiResult<ListingCodeLookup>>;

/** A Published apartment that is shown, placed in a ward of Da Nang, with its current Sale. */
const LISTING: ListingCodeLookupListing = {
  listingId: "01JG000000000000000000000A",
  code: "TD-7K3M-Q9TX",
  propertyType: "APARTMENT",
  wardName: "Hải Châu",
  wardType: "WARD",
  provinceName: "Thành phố Đà Nẵng",
  state: "PUBLISHED",
  visible: true,
  conditionsRead: true,
  reasons: [],
  reasonGroups: [],
  assignedSaleName: "A. Sale",
  assignedToViewer: false,
};

const answered = (data: ListingCodeLookup): ApiResult<ListingCodeLookup> => ({ ok: true, status: 200, replayed: false, data });
const found = (over: Partial<ListingCodeLookupListing> = {}) => answered({ outcome: "FOUND", listing: { ...LISTING, ...over } });
const NO_MATCH = answered({ outcome: "NO_MATCH", listing: null });
const OWNER_REQUEST = answered({ outcome: "OWNER_REQUEST_CODE", listing: null });
const ARCHIVED = found({ state: "ARCHIVED", visible: false, reasons: ["LISTING_STATE"] });
const URGENTLY_UNPUBLISHED = found({ state: "URGENTLY_UNPUBLISHED", visible: false, reasons: ["LISTING_STATE"] });
const httpFailure = (status: number): ApiResult<ListingCodeLookup> => ({
  ok: false,
  kind: "http",
  status,
  code: status === 400 ? "VALIDATION_FAILED" : status === 403 ? "FORBIDDEN" : "INTERNAL_ERROR",
  fieldErrors: status === 400 ? [{ field: "code", message: "x" }] : [],
});

/** A lookup whose answer the test gives when it wants. */
function deferred() {
  let resolve: (result: ApiResult<ListingCodeLookup>) => void = () => undefined;
  const promise = new Promise<ApiResult<ListingCodeLookup>>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

/** The workspace layout's provider, the panel inside React's Activity, as Next keeps a route left by a navigation. */
function panelTree(lookup: Lookup, mode: "visible" | "hidden" = "visible") {
  return (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <Activity mode={mode}>
        <CodeLookupPanel lookup={lookup} />
      </Activity>
    </NextIntlClientProvider>
  );
}

const region = () => screen.getByRole("region", { name: TITLE });
const input = () => within(region()).getByLabelText(LABEL) as HTMLInputElement;
const findButton = () => within(region()).getByRole("button", { name: FIND }) as HTMLButtonElement;
const answerArea = () => region().querySelector('[aria-live="polite"]') as HTMLElement;
const typeText = (text: string) => fireEvent.change(input(), { target: { value: text } });

/** Types `text`, presses Find, and lets the answer `result` arrive. */
async function lookUp(text: string, result: ApiResult<ListingCodeLookup>, lookup: Mock<Lookup>) {
  lookup.mockResolvedValueOnce(result);
  typeText(text);
  await act(async () => {
    fireEvent.click(findButton());
  });
}

/** The value next to a term of the result's description list. */
function valueOf(term: string): HTMLElement {
  const dt = within(region()).getByText(term, { selector: "dt" });
  return dt.nextElementSibling as HTMLElement;
}

/** The marks block: the element that holds the heading "Which line to use" and the marks. */
const marksBlock = () => within(region()).getByRole("heading", { level: 3, name: LINES_TITLE }).parentElement as HTMLElement;

describe("CodeLookupPanel (listing-detail E07-S15b, US-12, spec sections 2.3 to 2.5 and 5, UT-3)", () => {
  it("codeLookupPanel_box_labelHintLimitAndFind: the heading, the labelled box with its hint and limit, Find disabled on an empty or blank text, and no other control", () => {
    render(panelTree(vi.fn<Lookup>()));

    expect(within(region()).getByRole("heading", { level: 2, name: TITLE })).toBeTruthy();
    expect(within(region()).getByRole("search")).toBeTruthy();
    const box = input();
    expect(box.type).toBe("text");
    expect(box.maxLength).toBe(300);
    expect(box.getAttribute("autocomplete")).toBe("off");
    expect(box.getAttribute("spellcheck")).toBe("false");
    const hintId = box.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(hintId)?.textContent).toBe(HINT);

    expect(findButton().disabled).toBe(true);
    typeText("   ");
    expect(findButton().disabled).toBe(true);
    typeText("td");
    expect(findButton().disabled).toBe(false);

    // No report, no note, no record of a call (LK-8): one box and one button, and nothing else before an answer.
    expect(within(region()).getAllByRole("textbox")).toHaveLength(1);
    expect(within(region()).getAllByRole("button").map((button) => button.textContent)).toEqual([FIND]);
    expect(within(region()).queryAllByRole("link")).toEqual([]);
    expect(answerArea().textContent).toBe("");
  });

  it("codeLookupPanel_enter_runsFindOnceWhileRunning: Enter runs one lookup with the text as typed; another Enter or Find while it runs sends nothing", async () => {
    const pending = deferred();
    const lookup = vi.fn<Lookup>(() => pending.promise);
    render(panelTree(lookup));

    typeText("  td 7k3m q9tx ");
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(lookup.mock.calls).toEqual([["  td 7k3m q9tx "]]);

    fireEvent.keyDown(input(), { key: "Enter" });
    fireEvent.click(findButton());
    expect(findButton().disabled).toBe(true);
    expect(lookup).toHaveBeenCalledTimes(1);

    await act(async () => pending.resolve(NO_MATCH));
    expect(within(region()).getByText(NO_MATCH_TEXT)).toBeTruthy();
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it("codeLookupPanel_running_statusOnlyWhileRunning: Looking up the code… stands in a status while the lookup runs, and only then", async () => {
    const pending = deferred();
    render(panelTree(vi.fn<Lookup>(() => pending.promise)));
    expect(within(region()).queryByRole("status")).toBeNull();

    typeText("TD-7K3M-Q9TX");
    fireEvent.click(findButton());
    expect(within(region()).getByRole("status").textContent).toBe(RUNNING);

    await act(async () => pending.resolve(NO_MATCH));
    expect(within(region()).queryByRole("status")).toBeNull();
    expect(within(region()).queryByText(RUNNING)).toBeNull();
  });

  it("codeLookupPanel_found_resultLinksAndCaption: the code, type, ward, state, Not shown with the list's lines, the caption and the two links; Not recorded without type and ward", async () => {
    const lookup = vi.fn<Lookup>();
    render(panelTree(lookup));

    await lookUp(
      "TD-7K3M-Q9TX",
      found({ visible: false, reasons: ["ADVERTISING_RIGHT"], reasonGroups: ["NOT_STARTED"] }),
      lookup,
    );

    expect(valueOf("Code").textContent).toBe("TD-7K3M-Q9TX");
    expect(valueOf("Type").textContent).toBe("Apartment");
    expect(valueOf("Ward").textContent).toBe("Hải Châu (Ward), Thành phố Đà Nẵng");
    expect(valueOf("State").textContent).toBe("Published");
    const publicPage = valueOf("Public page");
    expect(within(publicPage).getByText("Not shown", { exact: true })).toBeTruthy();
    expect(within(publicPage).queryByText("Shown", { exact: true })).toBeNull();
    const reason = within(publicPage).getByText("Advertising right");
    expect(within(reason).getByText("Advertising has not started yet.")).toBeTruthy();
    expect(within(region()).getByText(INTERNAL)).toBeTruthy();
    expect(within(region()).getByRole("link", { name: "Open listing" }).getAttribute("href")).toBe(
      `/workspace/listings/${LISTING.listingId}`,
    );
    expect(within(region()).getByRole("link", { name: "Open history" }).getAttribute("href")).toBe(
      `/workspace/listings/${LISTING.listingId}#history`,
    );
    expect(within(region()).queryByRole("link", { name: /^History of/ })).toBeNull();
    // No real location, no staff id: the answer holds neither, and the screen shows only what it holds.
    expect(region().textContent).not.toContain(LISTING.listingId);

    await lookUp("TD-7K3M-Q9TX", found({ propertyType: null, wardName: null, wardType: null, provinceName: null }), lookup);

    expect(valueOf("Type").textContent).toBe("Not recorded");
    expect(valueOf("Ward").textContent).toBe("Not recorded");
    expect(within(valueOf("Public page")).getByText("Shown", { exact: true })).toBeTruthy();
  });

  it("codeLookupPanel_assignedSale_youAreTheSale: the Sale's name, You are the assigned Sale. for that Sale, and None without a name", async () => {
    const lookup = vi.fn<Lookup>();
    render(panelTree(lookup));

    await lookUp("TD-7K3M-Q9TX", found({ assignedToViewer: true }), lookup);
    expect(within(valueOf("Assigned Sale")).getByText("A. Sale")).toBeTruthy();
    expect(within(valueOf("Assigned Sale")).getByText("You are the assigned Sale.")).toBeTruthy();

    await lookUp("TD-7K3M-Q9TX", found(), lookup);
    expect(within(valueOf("Assigned Sale")).getByText("A. Sale")).toBeTruthy();
    expect(within(region()).queryByText("You are the assigned Sale.")).toBeNull();

    await lookUp("TD-7K3M-Q9TX", found({ assignedSaleName: null }), lookup);
    expect(valueOf("Assigned Sale").textContent).toBe("None");
    expect(within(region()).queryByText("You are the assigned Sale.")).toBeNull();
  });

  it("codeLookupPanel_noMatchOwnerRequestFailed_sentences: the one sentence of a miss, the owner request pointer, and the failure line, never read as a miss", async () => {
    const lookup = vi.fn<Lookup>();
    render(panelTree(lookup));

    await lookUp("TD-2222-2222", NO_MATCH, lookup);
    expect(within(answerArea()).getByText(NO_MATCH_TEXT)).toBeTruthy();

    await lookUp("SV-2222-2222", OWNER_REQUEST, lookup);
    expect(within(answerArea()).getByText(OWNER_REQUEST_TEXT)).toBeTruthy();
    expect(within(answerArea()).queryByText(NO_MATCH_TEXT)).toBeNull();

    for (const failure of [httpFailure(500), { ok: false, kind: "network" } as const, httpFailure(400)]) {
      await lookUp("TD-7K3M-Q9TX", failure, lookup);
      expect(within(answerArea()).getByText(FAILED)).toBeTruthy();
      expect(within(answerArea()).queryByText(NO_MATCH_TEXT)).toBeNull();
      expect(within(answerArea()).queryByText(OWNER_REQUEST_TEXT)).toBeNull();
    }
  });

  it("codeLookupPanel_sessionAnswer_nothingShown: a signed-out or unavailable answer shows nothing in the answer area", async () => {
    for (const session of [{ ok: false, kind: "signed-out" } as const, { ok: false, kind: "unavailable" } as const]) {
      const pending = deferred();
      const view = render(panelTree(vi.fn<Lookup>(() => pending.promise)));
      typeText("TD-7K3M-Q9TX");
      fireEvent.click(findButton());
      expect(within(region()).getByRole("status")).toBeTruthy();

      await act(async () => pending.resolve(session));

      expect(answerArea().textContent).toBe("");
      for (const sentence of [NO_MATCH_TEXT, OWNER_REQUEST_TEXT, FAILED, LINES_TITLE, RUNNING]) {
        expect(within(region()).queryByText(sentence)).toBeNull();
      }
      expect(within(region()).queryByRole("status")).toBeNull();
      view.unmount();
    }
  });

  it("codeLookupPanel_marks_perCase: the read-back for a shown listing, the general channel line for a listing not shown and a miss, both with the caller confirmation and exact-words marks; none for the owner request and a failure", async () => {
    const lookup = vi.fn<Lookup>();
    render(panelTree(lookup));

    await lookUp("TD-7K3M-Q9TX", found(), lookup);
    expect(within(marksBlock()).getByText(READ_BACK)).toBeTruthy();
    expect(within(region()).queryByText(CHANNEL_LINE)).toBeNull();
    expect(within(marksBlock()).getByText(IF_REPORTED)).toBeTruthy();
    expect(within(marksBlock()).getByText(EXACT_WORDS)).toBeTruthy();

    for (const result of [ARCHIVED, URGENTLY_UNPUBLISHED, NO_MATCH]) {
      await lookUp("TD-7K3M-Q9TX", result, lookup);
      expect(within(marksBlock()).getByText(CHANNEL_LINE)).toBeTruthy();
      expect(within(region()).queryByText(READ_BACK)).toBeNull();
      expect(within(marksBlock()).getByText(IF_REPORTED)).toBeTruthy();
      expect(within(marksBlock()).getByText(EXACT_WORDS)).toBeTruthy();
    }

    for (const result of [OWNER_REQUEST, httpFailure(500)]) {
      await lookUp("TD-7K3M-Q9TX", result, lookup);
      expect(within(region()).queryByRole("heading", { name: LINES_TITLE })).toBeNull();
      for (const mark of [READ_BACK, CHANNEL_LINE, IF_REPORTED, EXACT_WORDS]) {
        expect(within(region()).queryByText(mark)).toBeNull();
      }
    }
  });

  it("codeLookupPanel_marks_noVietnameseLetter: in every case with marks, the block is there and holds no Vietnamese letter", async () => {
    const lookup = vi.fn<Lookup>();
    render(panelTree(lookup));

    for (const result of [found(), ARCHIVED, URGENTLY_UNPUBLISHED, NO_MATCH]) {
      await lookUp("TD-7K3M-Q9TX", result, lookup);
      const block = marksBlock();
      const text = block.textContent ?? "";
      expect(text.length).toBeGreaterThan(LINES_TITLE.length);
      expect(text).not.toMatch(VIETNAMESE_LETTER);
    }
    // The ward is listing data shown as recorded (US-12 AC-6), outside the block.
    expect(VIETNAMESE_LETTER.test(LISTING.wardName ?? "")).toBe(true);
  });

  it("codeLookupPanel_lateAnswer_dropped: an answer to a Find from before the route was hidden never replaces a later Find's answer", async () => {
    const first = deferred();
    const second = deferred();
    const lookup = vi.fn<Lookup>().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { rerender } = render(panelTree(lookup));

    typeText("TD-7K3M-Q9TX");
    fireEvent.click(findButton());
    rerender(panelTree(lookup, "hidden"));
    rerender(panelTree(lookup, "visible"));

    typeText("TD-2222-2222");
    fireEvent.click(findButton());
    await act(async () => second.resolve(NO_MATCH));
    expect(within(answerArea()).getByText(NO_MATCH_TEXT)).toBeTruthy();

    await act(async () => first.resolve(found()));

    expect(lookup.mock.calls).toEqual([["TD-7K3M-Q9TX"], ["TD-2222-2222"]]);
    expect(within(answerArea()).getByText(NO_MATCH_TEXT)).toBeTruthy();
    expect(within(region()).queryByRole("link", { name: "Open listing" })).toBeNull();
    expect(within(region()).queryByText(READ_BACK)).toBeNull();
  });

  it("codeLookupPanel_afterFind_focusTextKeptNoForm: the focus is in the box after Find, the text stays across Finds that each replace the answer, and there is no form", async () => {
    const lookup = vi.fn<Lookup>();
    const { container } = render(panelTree(lookup));

    await lookUp("TD-2222-2222", NO_MATCH, lookup);
    expect(document.activeElement).toBe(input());
    expect(input().value).toBe("TD-2222-2222");
    expect(within(answerArea()).getByText(NO_MATCH_TEXT)).toBeTruthy();

    lookup.mockResolvedValueOnce(OWNER_REQUEST);
    await act(async () => {
      fireEvent.click(findButton());
    });
    expect(document.activeElement).toBe(input());
    expect(input().value).toBe("TD-2222-2222");
    expect(within(answerArea()).getByText(OWNER_REQUEST_TEXT)).toBeTruthy();
    expect(within(answerArea()).queryByText(NO_MATCH_TEXT)).toBeNull();
    expect(lookup.mock.calls).toEqual([["TD-2222-2222"], ["TD-2222-2222"]]);

    expect(container.querySelector("form")).toBeNull();
  });

  it("codeLookupPanel_typedCode_neverInAddressHistoryStorage: typing, a Find and its answer write no storage, move no history and leave the address as it was (E07S15b-D16, SV-379)", async () => {
    const spies = [
      vi.spyOn(Storage.prototype, "setItem"),
      vi.spyOn(window.history, "pushState"),
      vi.spyOn(window.history, "replaceState"),
    ];
    const before = { address: window.location.href, cookie: document.cookie, title: document.title };
    try {
      const lookup = vi.fn<Lookup>();
      render(panelTree(lookup));
      await lookUp("TD-2222-2222", NO_MATCH, lookup);
      await lookUp("https://example.test/properties/x-td-3333-3333", OWNER_REQUEST, lookup);
      await lookUp("TD-7K3M-Q9TX", found(), lookup);
      expect(within(region()).getByRole("link", { name: "Open listing" })).toBeTruthy();

      expect(lookup).toHaveBeenCalledTimes(3);
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
      expect({ local: localStorage.length, session: sessionStorage.length }).toEqual({ local: 0, session: 0 });
      expect({ address: window.location.href, cookie: document.cookie, title: document.title }).toEqual(before);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it("codeLookupPanel_hiddenWithAnswer_clearedWhenShown: a route hidden with an answer shows again as on a first visit", async () => {
    const lookup = vi.fn<Lookup>();
    const { rerender } = render(panelTree(lookup));
    await lookUp("TD-7K3M-Q9TX", found(), lookup);
    expect(within(region()).getByRole("link", { name: "Open listing" })).toBeTruthy();

    rerender(panelTree(lookup, "hidden"));
    rerender(panelTree(lookup, "visible"));

    expect(input().value).toBe("");
    expect(answerArea().textContent).toBe("");
    expect(within(region()).queryByRole("heading", { name: LINES_TITLE })).toBeNull();
    expect(within(region()).queryByRole("link", { name: "Open listing" })).toBeNull();
    expect(within(region()).queryByRole("status")).toBeNull();
    expect(findButton().disabled).toBe(true);
  });

  it("codeLookupPanel_phoneNumber_notSentAndSaid: a text that looks like a phone number sends nothing, takes the earlier answer away, says so and stays in the box, by Find and by Enter (SV-481)", async () => {
    const lookup = vi.fn<Lookup>(() => new Promise(() => undefined));
    render(panelTree(lookup));
    await lookUp("TD-7K3M-Q9TX", found(), lookup);
    expect(within(region()).getByRole("link", { name: "Open listing" })).toBeTruthy();

    const texts = [
      "0901234567",
      "  0901 234 567 ",
      "+84 901-234-567",
      "090/123/4567",
      "https://sunvibe.vn/properties/x-td-7k3m-q9tx 0901234567",
    ];
    for (const [index, text] of texts.entries()) {
      typeText(text);
      if (index % 2 === 0) fireEvent.click(findButton());
      else fireEvent.keyDown(input(), { key: "Enter" });

      expect(within(answerArea()).getByText(PHONE_SENTENCE)).toBeTruthy();
      expect(within(region()).queryByRole("link", { name: "Open listing" })).toBeNull();
      expect(within(region()).queryByRole("heading", { name: LINES_TITLE })).toBeNull();
      expect(within(region()).queryByRole("status")).toBeNull();
      expect(input().value).toBe(text);
      expect(document.activeElement).toBe(input());
    }
    expect(lookup.mock.calls).toEqual([["TD-7K3M-Q9TX"]]);

    await lookUp("TD-2222-2222", NO_MATCH, lookup);
    expect(within(answerArea()).getByText(NO_MATCH_TEXT)).toBeTruthy();
    expect(within(region()).queryByText(PHONE_SENTENCE)).toBeNull();
  });

  it("codeLookupPanel_publicLink_sentAsTypedThoughItHoldsDigits: a link of a public listing page is looked up as typed, whatever digits it holds (SV-481)", async () => {
    const lookup = vi.fn<Lookup>();
    render(panelTree(lookup));
    const links = [
      "https://sunvibe.vn/properties/phong-0901-234-567-td-7k3m-q9tx",
      "  http://localhost:3000/properties/td-7k3m-q9tx?ref=0901234567 ",
      "/properties/can-ho-td-7k3m-q9tx/#0901234567",
      "sunvibe.vn/properties/nha-0901234567-TD-7K3M-Q9TX",
    ];

    for (const link of links) {
      expect(containsSeparatedPhoneNumber(link)).toBe(true);
      await lookUp(link, NO_MATCH, lookup);
      expect(within(region()).queryByText(PHONE_SENTENCE)).toBeNull();
    }
    expect(lookup.mock.calls).toEqual(links.map((link) => [link]));
  });

  it("codeLookupPanel_listingCode_sentAsTyped: a listing code in any spelling and an owner request code are looked up as typed (SV-481)", async () => {
    const lookup = vi.fn<Lookup>();
    render(panelTree(lookup));
    const codes = ["TD-7K3M-Q9TX", "td 2345 6789", "8422 2222", "SV-2222-2222"];

    for (const code of codes) await lookUp(code, NO_MATCH, lookup);

    expect(lookup.mock.calls).toEqual(codes.map((code) => [code]));
  });

  it("codeLookupPanel_hiddenWhilePending_answerDropped: an answer that arrives while the route is hidden never shows", async () => {
    const pending = deferred();
    const lookup = vi.fn<Lookup>(() => pending.promise);
    const { rerender } = render(panelTree(lookup));
    typeText("TD-7K3M-Q9TX");
    fireEvent.click(findButton());

    rerender(panelTree(lookup, "hidden"));
    await act(async () => pending.resolve(found()));
    rerender(panelTree(lookup, "visible"));

    expect(input().value).toBe("");
    expect(answerArea().textContent).toBe("");
    expect(within(region()).queryByRole("heading", { name: LINES_TITLE })).toBeNull();
    expect(within(region()).queryByRole("status")).toBeNull();
    expect(lookup).toHaveBeenCalledTimes(1);
  });
});
