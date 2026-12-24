import { act, fireEvent, render, screen } from "@testing-library/react";
import { Suspense, startTransition, use, useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HOME_LISTINGS_ID, type HomeSearch } from "../lib/home-search-state";

// The router is replaced: its `push` opens a step of this test's own page part, whose answer the test holds (spec 7.8).
const { router, page } = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn() },
  page: { show: (() => {}) as (answer: Promise<Answer>) => void },
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { HomeClearForm } from "./home-clear-form";
import { HomePageList } from "./home-page-list";
import { useHomeSearch } from "./home-search-context";
import { HomeSearchForm } from "./home-search-form";
import { HomeSearchProvider } from "./home-search-provider";
import { ONE_PROVINCE_AREAS, inHomePage } from "./home-search.test-support";
import { HomeSortForm } from "./home-sort-form";

// The five steps of the home page in place (listing-search E07-S9 spec 3.2, 3.3; BR-15, BR-20; E07S9-D7, D10, D11, P5,
// P7), on a small page of the test with the real form, sort, clear and page list: the provider renders no element of
// its own; a pending choice changes nothing until "Tìm kiếm" and survives a sort and a page change; the steps that move
// to the list focus it and scroll to it at the press; a sort gives the focus back to its select; a step that follows a
// waiting one takes the order that one sent; once an answer shows, the next step starts from its address.

/** What a step's answer shows: the applied search of its address, and the state of the list. */
type Answer = { applied: HomeSearch; list: "cards" | "noMatch" | "failed" | "pastEnd"; totalPages: number };

/** One step of the page: the address pushed, its options, and the answer the test gives it. */
type Step = { href: string; options: unknown; answer: (shown: Answer) => void };

const LOADING = "Đang tải danh sách tin…";
const A: HomeSearch = { area: { kind: "ward", code: "20194", provinceCode: "48" }, range: "range2", order: "latest", page: 1 };
/** A's address: the ward and the second range. */
const A_HREF = "/?ward=20194&rent-from=5000000&rent-to=7999999";

const answerOf = (applied: HomeSearch, list: Answer["list"] = "cards", totalPages = 3): Answer => ({ applied, list, totalPages });

/** The block's content as the home block shows it: the loading sentence while a step waits, else the answer's state. */
function Block({ answer }: { answer: Answer }) {
  const { waiting } = useHomeSearch();
  if (waiting) return <p>{LOADING}</p>;
  if (answer.list === "failed") return <p>Chưa tải được danh sách tin.</p>;
  return (
    <div>
      <HomeClearForm applied={answer.applied} />
      <HomeSortForm applied={answer.applied} disabled={answer.list === "noMatch"} />
      {answer.list === "pastEnd" ? (
        <HomePageList applied={answer.applied} pastEnd />
      ) : (
        <HomePageList applied={answer.applied} totalPages={answer.totalPages} />
      )}
    </div>
  );
}

/** The home page's two parts over the answer last shown: the form in its section, the block in the list section. */
function TestPage({ first }: { first: Answer }) {
  const [step, setStep] = useState<Promise<Answer> | null>(null);
  useEffect(() => {
    page.show = setStep;
  }, []);
  // A step without its answer suspends inside the step's transition, so the page stays as it was meanwhile.
  const answer = step === null ? first : use(step);
  return (
    <>
      <section aria-label="Nơi chúng ta bắt đầu">
        <HomeSearchForm areas={ONE_PROVINCE_AREAS} applied={answer.applied} />
      </section>
      <section id={HOME_LISTINGS_ID} tabIndex={-1} aria-label="Tin cho thuê">
        <Block answer={answer} />
      </section>
    </>
  );
}

/** Opens the page on `first`; each step's `push` is held until the test answers it. */
function open(first: Answer) {
  const steps: Step[] = [];
  router.push.mockImplementation((href: string, options: unknown) => {
    let answer: (shown: Answer) => void = () => {};
    const held = new Promise<Answer>((resolve) => {
      answer = resolve;
    });
    steps.push({ href, options, answer });
    page.show(held);
  });
  const view = render(
    inHomePage(
      <Suspense fallback={null}>
        <TestPage first={first} />
      </Suspense>,
    ),
  );
  return { steps, view };
}

const hrefs = (steps: Step[]) => steps.map((step) => step.href);
const areaSelect = () => screen.getByRole("combobox", { name: "Khu vực" }) as HTMLSelectElement;
const rangeSelect = () => screen.getByRole("combobox", { name: "Khoảng giá" }) as HTMLSelectElement;
const sortSelect = () => screen.getByRole("combobox", { name: "Sắp xếp:" }) as HTMLSelectElement;
const searchButton = () => screen.getByRole("button", { name: "Tìm kiếm" });
const section = () => document.getElementById(HOME_LISTINGS_ID) as HTMLElement;
const boxes = () => [areaSelect().value, rangeSelect().value];

async function search() {
  await act(async () => {
    fireEvent.click(searchButton());
  });
}
async function sortBy(value: string) {
  await act(async () => {
    fireEvent.change(sortSelect(), { target: { value } });
  });
}
async function clear() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Xóa bộ lọc" }));
  });
}
async function press(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole("link", { name }));
  });
}
async function answer(step: Step, shown: Answer) {
  await act(async () => {
    step.answer(shown);
  });
}
/** The page shows another address without a step, as Back does: in a transition, so the page stays until it shows. */
async function back(shown: Answer) {
  await act(async () => {
    startTransition(() => page.show(Promise.resolve(shown)));
  });
}

let reduced = false;
const scrollIntoView = vi.fn();

describe("HomeSearchProvider", () => {
  beforeEach(() => {
    router.push.mockReset();
    router.replace.mockReset();
    reduced = false;
    scrollIntoView.mockReset();
    // jsdom has neither: the scroll is watched, and the visitor's motion setting is the test's.
    Element.prototype.scrollIntoView = scrollIntoView;
    window.matchMedia = vi.fn((query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)" && reduced,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;
  });

  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    Reflect.deleteProperty(window, "matchMedia");
  });

  it("homeSearchProvider_noFormNoBlock_childrenOnly", () => {
    // The root of the home page: its children and no element of its own (with the switch off, no form and no block).
    const { container } = render(
      <HomeSearchProvider>
        <h2>Nơi chúng ta bắt đầu</h2>
      </HomeSearchProvider>,
    );
    expect(container.innerHTML).toBe("<h2>Nơi chúng ta bắt đầu</h2>");

    // Outside a provider the steps do nothing and nothing waits.
    function Outside() {
      const steps = useHomeSearch();
      return (
        <button type="button" onClick={() => steps.clear(A)}>
          {[steps.waiting, steps.summary, steps.choice].join("|")}
        </button>
      );
    }
    render(<Outside />);
    fireEvent.click(screen.getByRole("button", { name: "false||" }));
    expect(router.push).not.toHaveBeenCalled();
  });

  it("homeSearchProvider_pendingChoice_survivesSortAndPage", async () => {
    const { steps } = open(answerOf(A));

    // The choice alone: nothing moves (US-11 AC-10).
    fireEvent.change(areaSelect(), { target: { value: "ward:20242" } });
    expect(boxes()).toEqual(["ward:20242", "range2"]);
    expect(router.push).not.toHaveBeenCalled();

    await sortBy("rent-asc");
    await answer(steps[0], answerOf({ ...A, order: "rent-asc" }));
    expect(boxes()).toEqual(["ward:20242", "range2"]);

    await press("Trang 2");
    await answer(steps[1], answerOf({ ...A, order: "rent-asc", page: 2 }));
    expect(boxes()).toEqual(["ward:20242", "range2"]);

    // "Tìm kiếm" then searches it, with the order in use (brief example 24).
    await search();
    expect(hrefs(steps)).toEqual([
      `${A_HREF}&sort=rent-asc`,
      `${A_HREF}&sort=rent-asc&page=2`,
      "/?ward=20242&rent-from=5000000&rent-to=7999999&sort=rent-asc",
    ]);
    // Each step is one history entry, without Next's own scroll.
    expect(steps.map((step) => step.options)).toEqual([{ scroll: false }, { scroll: false }, { scroll: false }]);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("homeSearchProvider_appliedChanges_boxesFollow", async () => {
    open(answerOf(A));

    // A choice on A; the page then shows another area and range (Back, or a step): the boxes take its values.
    fireEvent.change(areaSelect(), { target: { value: "ward:20242" } });
    await back(answerOf({ area: null, range: "range4", order: "latest", page: 1 }));
    expect(boxes()).toEqual(["", "range4"]);

    // A choice there; A again: A's values.
    fireEvent.change(rangeSelect(), { target: { value: "range1" } });
    expect(boxes()).toEqual(["", "range1"]);
    await back(answerOf(A));
    expect(boxes()).toEqual(["ward:20194", "range2"]);
  });

  it("homeSearchProvider_clear_boxesEmptyAtOnce", async () => {
    const { steps } = open(answerOf(A));
    fireEvent.change(areaSelect(), { target: { value: "ward:20242" } });

    await clear();

    // Before the answer: both boxes empty, the block waiting.
    expect(hrefs(steps)).toEqual(["/"]);
    expect(boxes()).toEqual(["", ""]);
    expect(screen.getByText(LOADING)).toBeTruthy();
    await answer(steps[0], answerOf({ area: null, range: null, order: "latest", page: 1 }));
    expect(boxes()).toEqual(["", ""]);
  });

  it("homeSearchProvider_backAfterSearch_oldChoiceGone", async () => {
    const { steps } = open(answerOf(A));

    fireEvent.change(areaSelect(), { target: { value: "ward:20242" } });
    await search();
    await answer(steps[0], answerOf({ ...A, area: { kind: "ward", code: "20242", provinceCode: "48" } }));
    expect(boxes()).toEqual(["ward:20242", "range2"]);

    // Back to A: the boxes show A's values, not the choice once made there.
    await back(answerOf(A));
    expect(boxes()).toEqual(["ward:20194", "range2"]);
  });

  it("homeSearchProvider_search_listFocusedAndScrolled", async () => {
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    try {
      const { view } = open(answerOf(A));
      act(() => areaSelect().focus());

      await search();

      // At the press, before the answer: the list section has the focus, without a jump of its own, and is scrolled to
      // its start, smoothly.
      expect(document.activeElement).toBe(section());
      expect(focus.mock.contexts.at(-1)).toBe(section());
      expect(focus.mock.calls.at(-1)).toEqual([{ preventScroll: true }]);
      expect(scrollIntoView.mock.calls).toEqual([[{ behavior: "smooth", block: "start" }]]);
      expect(scrollIntoView.mock.contexts[0]).toBe(section());
      view.unmount();

      // A visitor who asks for reduced motion: at once.
      reduced = true;
      scrollIntoView.mockReset();
      open(answerOf(A));
      await search();
      expect(document.activeElement).toBe(section());
      expect(scrollIntoView.mock.calls).toEqual([[{ behavior: "instant", block: "start" }]]);
    } finally {
      focus.mockRestore();
    }
  });

  it("homeSearchProvider_pageFirstPageAndClear_listFocusedAndScrolled", async () => {
    const { steps } = open(answerOf(A));

    // A page button.
    act(() => areaSelect().focus());
    scrollIntoView.mockClear();
    await press("Trang 2");
    expect(document.activeElement).toBe(section());
    expect(scrollIntoView.mock.calls).toEqual([[{ behavior: "smooth", block: "start" }]]);
    await answer(steps[0], answerOf({ ...A, page: 9 }, "pastEnd"));

    // "Về trang đầu", past the end.
    act(() => areaSelect().focus());
    scrollIntoView.mockClear();
    await press("Về trang đầu");
    expect(document.activeElement).toBe(section());
    expect(scrollIntoView.mock.calls).toEqual([[{ behavior: "smooth", block: "start" }]]);
    await answer(steps[1], answerOf(A));

    // "Xóa bộ lọc".
    act(() => areaSelect().focus());
    scrollIntoView.mockClear();
    await clear();
    expect(document.activeElement).toBe(section());
    expect(scrollIntoView.mock.calls).toEqual([[{ behavior: "smooth", block: "start" }]]);

    expect(hrefs(steps)).toEqual([`${A_HREF}&page=2`, A_HREF, "/"]);
  });

  it("homeSearchProvider_ownSearchWaits_buttonDisabled", async () => {
    const { steps } = open(answerOf(A));

    await search();
    expect(searchButton().matches(":disabled")).toBe(true);
    await answer(steps[0], answerOf(A));
    expect(searchButton().matches(":disabled")).toBe(false);

    // While a sort waits, "Tìm kiếm" can be pressed.
    await sortBy("rent-desc");
    expect(screen.getByText(LOADING)).toBeTruthy();
    expect(searchButton().matches(":disabled")).toBe(false);
  });

  it("homeSearchProvider_sort_noScrollFocusBack", async () => {
    const { steps } = open(answerOf(A));

    act(() => sortSelect().focus());
    await sortBy("rent-asc");
    // No scroll. While it waits the block shows its loading sentence: the select is gone with the list.
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(screen.queryByRole("combobox", { name: "Sắp xếp:" })).toBeNull();
    await answer(steps[0], answerOf({ ...A, order: "rent-asc" }));
    // The focus is on the new select when the answer shows.
    expect(document.activeElement).toBe(sortSelect());
    expect(sortSelect().value).toBe("rent-asc");
    expect(scrollIntoView).not.toHaveBeenCalled();

    // The visitor moves the focus while the next sort waits: it stays where they put it.
    await sortBy("rent-desc");
    act(() => areaSelect().focus());
    await answer(steps[1], answerOf({ ...A, order: "rent-desc" }));
    expect(document.activeElement).toBe(areaSelect());
    expect(hrefs(steps)).toEqual([`${A_HREF}&sort=rent-asc`, `${A_HREF}&sort=rent-desc`]);
  });

  it("homeSearchProvider_sortFails_focusOnList", async () => {
    // No select in the answer (a failure), or a disabled one (no match): the list section.
    for (const list of ["failed", "noMatch"] as const) {
      const { steps, view } = open(answerOf(A));
      act(() => sortSelect().focus());
      await sortBy("rent-asc");
      await answer(steps[0], answerOf({ ...A, order: "rent-asc" }, list));
      expect(document.activeElement, list).toBe(section());
      expect(scrollIntoView, list).not.toHaveBeenCalled();
      view.unmount();
    }
  });

  it("homeSearchProvider_sortThenSearch_orderKept", async () => {
    const { steps } = open(answerOf(A));

    await sortBy("rent-desc");
    // While the sort waits the form is the only control: a new range, then "Tìm kiếm" with the order just sent.
    fireEvent.change(rangeSelect(), { target: { value: "range4" } });
    await search();

    expect(hrefs(steps)).toEqual([`${A_HREF}&sort=rent-desc`, "/?ward=20194&rent-from=12000000&sort=rent-desc"]);
  });

  it("homeSearchProvider_clearThenSearch_defaultOrder", async () => {
    const { steps } = open(answerOf({ ...A, order: "rent-asc" }));

    await clear();
    fireEvent.change(rangeSelect(), { target: { value: "range1" } });
    await search();

    // After "Xóa bộ lọc" the default order, not the order of the list that was on the screen.
    expect(hrefs(steps)).toEqual(["/", "/?rent-to=4999999"]);
  });

  it("homeSearchProvider_answerShown_nextStepFromAppliedSearch", async () => {
    // Once the answer to the last step shows, cards or a failure, the next step starts from the search of the address
    // on the screen: here the page then shows A again (Back), in the default order.
    for (const list of ["cards", "failed"] as const) {
      const { steps, view } = open(answerOf(A));
      await sortBy("rent-desc");
      await answer(steps[0], answerOf({ ...A, order: "rent-desc" }, list));
      await back(answerOf(A));
      await search();
      expect(hrefs(steps), list).toEqual([`${A_HREF}&sort=rent-desc`, A_HREF]);
      view.unmount();
    }
  });
});
