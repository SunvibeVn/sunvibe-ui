import { act, fireEvent, render, screen } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { Suspense, use, useEffect, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import messages from "@/i18n/messages/vi.json";

import type { HomeSearch } from "../lib/home-search-state";

// The router is replaced: its `push` opens a step of this test's own list, whose answer the test holds (spec 7.8).
const { router, page } = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn() },
  page: { show: (() => {}) as (answer: Promise<string>) => void },
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { HomeListingsPanel } from "./home-listings-panel";
import { useHomeSearch } from "./home-search-context";
import { inHomePage } from "./home-search.test-support";
import { HomeSummaryProvider } from "./home-summary-provider";

// The home block's place under its title and trust link (listing-search E07-S9 spec 3.3, 3.4, 6.1; US-11 AC-5, BR-16;
// E07S9-D15): while a step waits, the loading sentence and nothing of the list; else the list. One hidden status line
// says the outcome of the list on the screen, and nothing while a step waits.
const LOADING = "Đang tải danh sách tin…";
const A: HomeSearch = { area: null, range: null, order: "latest", page: 1 };
const s = createTranslator({ locale: "vi", messages, namespace: "ListingSearch" });

/** The six outcomes of spec 3.4 in the words of 6.2: cards, page 50 capped, past the end, no match, no listing, failed. */
const OUTCOMES = [
  s("home.status", { count: 142, page: 3, total: 8 }),
  s("home.statusCapped", { page: 50, total: 50 }),
  s("home.statusPastEnd", { count: 25 }),
  s("home.statusNone"),
  s("home.statusNone"),
  s("home.statusFailed"),
];

/** A list of the test: its sentence as the summary, a select of its own, and a button that opens page 2 in place. */
function List({ summary }: { summary: string }) {
  const { toPage } = useHomeSearch();
  return (
    <HomeSummaryProvider summary={summary}>
      <div>
        <label htmlFor="test-order">Sắp xếp:</label>
        <select id="test-order" />
        <button type="button" onClick={() => toPage(2, A)}>
          Trang 2
        </button>
      </div>
    </HomeSummaryProvider>
  );
}

/** The block over the sentence last shown; a step without its answer suspends in its transition. */
function TestBlock({ first }: { first: string }) {
  const [step, setStep] = useState<Promise<string> | null>(null);
  useEffect(() => {
    page.show = setStep;
  }, []);
  const summary = step === null ? first : use(step);
  return (
    <HomeListingsPanel loading={LOADING}>
      <List summary={summary} />
    </HomeListingsPanel>
  );
}

/** Opens the block on `first`; each step's `push` is held until the test answers it. */
function open(first: string) {
  const answers: Array<(summary: string) => void> = [];
  router.push.mockImplementation(() => {
    let answer: (summary: string) => void = () => {};
    page.show(
      new Promise<string>((resolve) => {
        answer = resolve;
      }),
    );
    answers.push(answer);
  });
  const view = render(
    inHomePage(
      <Suspense fallback={null}>
        <TestBlock first={first} />
      </Suspense>,
    ),
  );
  return { answers, view };
}

const statuses = () => document.querySelectorAll("[role='status']");

async function openPageTwo() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Trang 2" }));
  });
}

describe("HomeListingsPanel", () => {
  beforeEach(() => {
    router.push.mockReset();
  });

  it("homeListingsPanel_pending_loadingOnly", async () => {
    const { answers } = open(OUTCOMES[0]);
    expect(screen.queryByText(LOADING)).toBeNull();
    expect(screen.getByRole("combobox", { name: "Sắp xếp:" })).toBeTruthy();

    await openPageTwo();
    // While the step waits: the loading sentence, its whole element's text, and nothing of the list for anyone.
    const loading = screen.getByText(LOADING);
    expect(loading.textContent?.trim()).toBe(LOADING);
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Trang 2" })).toBeNull();
    expect(screen.getByText("Trang 2").closest("[inert]")).not.toBeNull();

    await act(async () => {
      answers[0](OUTCOMES[1]);
    });
    expect(screen.queryByText(LOADING)).toBeNull();
    expect(screen.getByRole("combobox", { name: "Sắp xếp:" })).toBeTruthy();
    expect(screen.getByText("Trang 2").closest("[inert]")).toBeNull();
  });

  it("homeListingsPanel_pending_listKeepsItsRoom", async () => {
    // A sort moves nothing (spec 3.3): while it waits, the list keeps its room, so the page does not get shorter and the
    // browser keeps its scroll position. It is out of sight, out of the tab order and away from a screen reader, and the
    // loading sentence lies over its start, taking no room of its own.
    const { answers } = open(OUTCOMES[0]);
    await openPageTwo();
    const list = screen.getByText("Trang 2").closest("[inert]");
    expect(list, "inert, not removed from the layout").not.toBeNull();
    expect(list?.closest("[hidden]"), "no hidden attribute").toBeNull();
    expect(list?.getAttribute("aria-hidden")).toBe("true");
    expect(list?.className.split(" ")).toContain("invisible");
    const loading = screen.getByText(LOADING);
    expect(loading.className.split(" ")).toEqual(expect.arrayContaining(["absolute", "inset-x-0", "top-0"]));
    expect(loading.parentElement, "laid over the list's place").toBe(list?.parentElement);
    expect(loading.parentElement?.className.split(" ")).toContain("relative");

    await act(async () => {
      answers[0](OUTCOMES[1]);
    });
    expect(screen.getByText("Trang 2").closest("[aria-hidden]")).toBeNull();
    expect(screen.getByText("Trang 2").closest(".invisible")).toBeNull();
  });

  it("homeListingsPanel_status_eachOutcome", async () => {
    const { answers } = open(OUTCOMES[0]);
    expect(statuses()).toHaveLength(1);
    expect(statuses()[0].textContent).toBe(OUTCOMES[0]);
    // Hidden from the eye, not from a screen reader.
    expect(statuses()[0].className).toContain("sr-only");

    for (const [at, outcome] of OUTCOMES.slice(1).entries()) {
      await openPageTwo();
      expect(statuses()).toHaveLength(1);
      expect(statuses()[0].textContent, "empty while the step waits").toBe("");
      await act(async () => {
        answers[at](outcome);
      });
      expect(statuses()).toHaveLength(1);
      expect(statuses()[0].textContent).toBe(outcome);
    }
  });

  it("homeListingsPanel_noProvider_childrenAndEmptyStatus", () => {
    // As the section's test renders it: no provider, no messages; the children, an empty status line, no loading sentence.
    const { container } = render(
      <HomeListingsPanel loading={LOADING}>
        <p>the list</p>
      </HomeListingsPanel>,
    );

    expect(screen.getByText("the list").closest("[hidden]")).toBeNull();
    expect(statuses()).toHaveLength(1);
    expect(statuses()[0].textContent).toBe("");
    expect(container.textContent).toBe("the list");
  });
});
