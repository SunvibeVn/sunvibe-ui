import { act, fireEvent, render, screen } from "@testing-library/react";
import { Suspense, use, useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { router } = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { HOME_SORT_ID, type HomeSearch } from "../lib/home-search-state";

import { chooseAsBrowser, openServerHtml } from "./early-choice.test-support";
import { useHomeSearch } from "./home-search-context";
import { HomeSortForm } from "./home-sort-form";
import { inHomePage } from "./home-search.test-support";
import { HomeSummaryProvider } from "./home-summary-provider";

// "Sắp xếp:" of the home block (listing-search E07-S9 spec 3.3, 3.4, 6.3; BR-4; Q-3 row 5; E07S9-D10, P7): the three
// names, the order in use selected, disabled at 0; a change sorts in place: the applied area and range, the new order,
// page 1, one history entry without a scroll.
const APPLIED: HomeSearch = { area: { kind: "ward", code: "20194", provinceCode: "48" }, range: "range2", order: "rent-desc", page: 3 };

function sortSelect(): HTMLSelectElement {
  return screen.getByRole("combobox", { name: "Sắp xếp:" }) as HTMLSelectElement;
}

/** Opens an answer on `HeldPage`: a step's own, or the one of before on Back. */
let show: (answer: Promise<HomeSearch>) => void = () => {};

/**
 * The box as the home page holds it: it stays on the page while a step waits for its answer, and it is in the list's
 * Suspense hole, hydrated after the page around it, with the list's status sentence, which changes the page's context in
 * the commit that hydrates the list.
 */
function HeldPage({ first, disabled = false }: { first: HomeSearch; disabled?: boolean }) {
  const [step, setStep] = useState<Promise<HomeSearch> | null>(null);
  useEffect(() => {
    show = setStep;
  }, []);
  const applied = step === null ? first : use(step);
  return (
    <Suspense fallback={null}>
      <HomeSummaryProvider summary="142 căn hộ. Trang 1 trên 8.">
        <HomeSortForm applied={applied} disabled={disabled} />
      </HomeSummaryProvider>
    </Suspense>
  );
}

/** Each `push` opens a step that waits. */
const holdSteps = () => router.push.mockImplementation(() => show(new Promise(() => {})));

describe("HomeSortForm", () => {
  beforeEach(() => {
    router.push.mockReset();
    router.replace.mockReset();
  });

  it("homeSortForm_threeNames_orderInUse", async () => {
    const view = render(inHomePage(<HomeSortForm applied={APPLIED} disabled={false} />));

    const select = sortSelect();
    expect(Array.from(select.options, (option) => [option.value, option.textContent])).toEqual([
      ["", "Mới nhất"],
      ["rent-asc", "Giá thấp đến cao"],
      ["rent-desc", "Giá cao đến thấp"],
    ]);
    expect(select.selectedOptions[0]?.textContent).toBe("Giá cao đến thấp");
    expect(select.id).toBe(HOME_SORT_ID);
    expect(select.matches(":disabled")).toBe(false);
    // The prototype's measures: the label 12 px muted; the select 36 px high, 16 px, 13 px from 760 px.
    const label = select.labels?.[0] as HTMLLabelElement;
    expect(label.className).toContain("text-caption");
    expect(label.className).toContain("text-ink-muted");
    for (const token of ["min-h-9", "text-body", "tablet:text-meta"]) expect(select.className).toContain(token);

    await act(async () => {
      fireEvent.change(select, { target: { value: "rent-asc" } });
    });
    expect(router.push.mock.calls).toEqual([["/?ward=20194&rent-from=5000000&rent-to=7999999&sort=rent-asc", { scroll: false }]]);
    expect(router.replace).not.toHaveBeenCalled();
    view.unmount();

    // "Mới nhất" is the default order: no `sort` in the address.
    router.push.mockReset();
    const latest = render(inHomePage(<HomeSortForm applied={APPLIED} disabled={false} />));
    await act(async () => {
      fireEvent.change(sortSelect(), { target: { value: "" } });
    });
    expect(router.push.mock.calls).toEqual([["/?ward=20194&rent-from=5000000&rent-to=7999999", { scroll: false }]]);
    latest.unmount();

    // At 0 (no match, no listing): disabled, the order in use still shown.
    render(inHomePage(<HomeSortForm applied={{ ...APPLIED, order: "latest" }} disabled />));
    expect(sortSelect().matches(":disabled")).toBe(true);
    expect(sortSelect().selectedOptions[0]?.textContent).toBe("Mới nhất");
  });

  it("homeSortForm_backWhileSortWaits_orderOfTheAddress (SV-470)", async () => {
    // Back ends the wait with the search of before.
    const first: HomeSearch = { ...APPLIED, order: "latest" };
    holdSteps();
    render(inHomePage(<HeldPage first={first} />));

    await act(async () => {
      fireEvent.change(sortSelect(), { target: { value: "rent-asc" } });
    });
    expect(sortSelect().value).toBe("rent-asc");
    await act(async () => show(Promise.resolve(first)));

    expect(sortSelect().value).toBe("");
  });

  describe("a choice made before the page's scripts ran", () => {
    const FIRST: HomeSearch = { area: null, range: null, order: "latest", page: 1 };
    let opened: ReturnType<typeof openServerHtml>;
    const open = (applied: HomeSearch, disabled = false) => {
      holdSteps();
      opened = openServerHtml(() => inHomePage(<HeldPage first={applied} disabled={disabled} />));
    };
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("homeSortForm_choiceBeforeScripts_sortsOnce", async () => {
      open(FIRST);

      chooseAsBrowser(sortSelect(), "rent-desc");
      await opened.hydrate();

      expect(router.push.mock.calls).toEqual([["/?sort=rent-desc", { scroll: false }]]);
      expect(sortSelect().value).toBe("rent-desc");
    });

    it("homeSortForm_choiceWhileHydrating_sortsOnce: the choice itself starts the hydration", async () => {
      open(FIRST);

      opened.startHydration();
      chooseAsBrowser(sortSelect(), "rent-desc");

      await vi.waitFor(() => expect(router.push).toHaveBeenCalled());
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(router.push.mock.calls).toEqual([["/?sort=rent-desc", { scroll: false }]]);
      expect(sortSelect().value).toBe("rent-desc");
    });

    it("homeSortForm_searchAnsweredRightAfterTheList_orderKept: a wait may end in the moment after the list is hydrated", async () => {
      // Whatever the form would leave for that moment runs after the answer here.
      const later: Array<() => void> = [];
      vi.stubGlobal("queueMicrotask", (callback: () => void) => later.push(callback));
      let search: () => void = () => {};
      function Search() {
        const steps = useHomeSearch();
        useEffect(() => {
          search = () => {
            const boxes = new FormData();
            boxes.set("range", "range2");
            steps.search(boxes, FIRST);
          };
        });
        return null;
      }
      const answers: Array<(applied: HomeSearch) => void> = [];
      router.push.mockImplementation(() => show(new Promise((resolve) => answers.push(resolve))));
      opened = openServerHtml(() =>
        inHomePage(
          <>
            <Search />
            <HeldPage first={FIRST} />
          </>,
        ),
      );
      chooseAsBrowser(sortSelect(), "rent-desc");
      await opened.hydrate();
      await act(async () => search());
      await act(async () => answers.at(-1)?.({ ...FIRST, range: "range2", order: router.push.mock.lastCall?.[0].includes("sort") ? "rent-desc" : "latest" }));
      await act(async () => later.forEach((callback) => callback()));

      expect(router.push.mock.lastCall?.[0]).toBe("/?rent-from=5000000&rent-to=7999999&sort=rent-desc");
      expect(sortSelect().value).toBe("rent-desc");
    });

    it("homeSortForm_noEarlyChoice_noStep: nothing is sent, and the page is hydrated without a difference", async () => {
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
      for (const [applied, disabled] of [[FIRST, false], [APPLIED, false], [APPLIED, true]] as const) {
        open(applied, disabled);
        await opened.hydrate();

        expect(router.push).not.toHaveBeenCalled();
        expect(sortSelect().value).toBe(applied.order === "latest" ? "" : applied.order);
        // The browser restores no value here on Back or a reload: the address says the order.
        expect(sortSelect().form?.getAttribute("autocomplete")).toBe("off");
        await opened.close();
      }
      expect(consoleError).not.toHaveBeenCalled();
    });
  });
});
