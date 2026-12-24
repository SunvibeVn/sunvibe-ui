import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { Suspense, use, useEffect, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AppliedSearch } from "../lib/search-page-flow";

// The router is replaced: its `push` opens a step of this test's own page part, whose answer the test holds (spec 7.8).
const { router, page } = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn() },
  page: { show: (() => {}) as (answer: Promise<AppliedSearch>) => void },
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import messages from "@/i18n/messages/vi.json";

import { DA_NANG, HAI_CHAU, HA_NOI, HOA_VANG, SON_TRA, appliedOf } from "../lib/search-place.test-support";

import { chooseAsBrowser, openServerHtml } from "./early-choice.test-support";
import { SearchFilterForm } from "./search-filter-form";
import { SearchSortForm } from "./search-sort-form";
import { SearchTargetProvider } from "./search-target-provider";

// Two quick choices on the search page (listing-search E07-S9 spec 3.7; E07S9-D7, P4; SV-391 item 6): the filter form
// and the order form build the next address from the last search sent from the page, until its answer shows; it then
// ends, whatever address the answer applies. A sort never takes a typed rent that was not applied.
const WARDS = [HOA_VANG, SON_TRA, HAI_CHAU];

/** One step of the page: the address pushed, and the answer the test gives it (the applied search it shows). */
type Step = { href: string; answer: (applied: AppliedSearch) => void };

/** The search page's two forms in the provider, as the page body puts them, over the applied search of the last answer. */
function Page({ first }: { first: AppliedSearch }) {
  const [step, setStep] = useState<Promise<AppliedSearch> | null>(null);
  useEffect(() => {
    page.show = setStep;
  }, []);
  // A step without its answer suspends inside the step's transition, so the forms stay as they were, as a navigation
  // that waits for the next page keeps the page shown.
  const applied = step === null ? first : use(step);
  return (
    <>
      <SearchFilterForm provinces={[DA_NANG, HA_NOI]} provinceWards={WARDS} applied={applied} />
      <SearchSortForm applied={applied} />
    </>
  );
}

/** Holds each `push` as a step until the test answers it. */
function holdSteps(): Step[] {
  const steps: Step[] = [];
  router.push.mockImplementation((href: string) => {
    let answer: (applied: AppliedSearch) => void = () => {};
    const held = new Promise<AppliedSearch>((resolve) => {
      answer = resolve;
    });
    steps.push({ href, answer });
    page.show(held);
  });
  return steps;
}

/** Opens the page on `first`; each `push` is a step held until the test answers it. */
function open(first: AppliedSearch): Step[] {
  const steps = holdSteps();
  render(
    <NextIntlClientProvider locale="vi" messages={messages} timeZone="Asia/Ho_Chi_Minh">
      <SearchTargetProvider>
        <Suspense fallback={null}>
          <Page first={first} />
        </Suspense>
      </SearchTargetProvider>
    </NextIntlClientProvider>,
  );
  return steps;
}

async function apply() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
  });
}

async function sortBy(value: string) {
  await act(async () => {
    fireEvent.change(screen.getByRole("combobox", { name: "Xếp theo" }), { target: { value } });
  });
}

function type(name: "Từ" | "Đến", value: string) {
  fireEvent.change(screen.getByRole("textbox", { name }), { target: { value } });
}

describe("SearchTargetProvider", () => {
  beforeEach(() => {
    router.push.mockReset();
    router.replace.mockReset();
  });

  it("searchTargetProvider_filterThenSort_bothInTheSecondAddress", async () => {
    const steps = open(appliedOf({ province: DA_NANG }));

    fireEvent.click(screen.getByRole("checkbox", { name: "Phường Hải Châu" }));
    await apply();
    // The first step has no answer yet: the sort is made on the search just sent.
    await sortBy("rent-asc");

    expect(steps.map((step) => step.href)).toEqual([
      "/rentals/long-term?province=48&ward=20194",
      "/rentals/long-term?province=48&ward=20194&sort=rent-asc",
    ]);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("searchTargetProvider_orderBeforeScriptsThenFilter_bothInTheSecondAddress", async () => {
    // One commit hydrates the provider and the forms, as on the page.
    const steps = holdSteps();
    const opened = openServerHtml(() => (
      <NextIntlClientProvider locale="vi" messages={messages} timeZone="Asia/Ho_Chi_Minh">
        <Suspense fallback={null}>
          <SearchTargetProvider>
            <Page first={appliedOf({ province: DA_NANG })} />
          </SearchTargetProvider>
        </Suspense>
      </NextIntlClientProvider>
    ));

    chooseAsBrowser(screen.getByRole("combobox", { name: "Xếp theo" }) as HTMLSelectElement, "rent-asc");
    await opened.hydrate();
    fireEvent.click(screen.getByRole("checkbox", { name: "Phường Hải Châu" }));
    await apply();

    expect(steps.map((step) => step.href)).toEqual([
      "/rentals/long-term?province=48&sort=rent-asc",
      "/rentals/long-term?province=48&ward=20194&sort=rent-asc",
    ]);
  });

  it("searchTargetProvider_sortThenFilter_bothInTheSecondAddress", async () => {
    const steps = open(appliedOf({ province: DA_NANG }));

    await sortBy("rent-asc");
    // The sort has no answer yet: "Áp dụng" keeps its order.
    fireEvent.click(screen.getByRole("checkbox", { name: "Phường Hải Châu" }));
    await apply();

    expect(steps.map((step) => step.href)).toEqual([
      "/rentals/long-term?province=48&sort=rent-asc",
      "/rentals/long-term?province=48&ward=20194&sort=rent-asc",
    ]);
  });

  it("searchTargetProvider_invertedPairThenSort_addressWithoutRents", async () => {
    const steps = open(appliedOf({ province: DA_NANG }));

    type("Từ", "9.000.000");
    type("Đến", "1.000.000");
    await apply();
    // The answer shows with the applied address of before: the inverted pair is dropped, and the wait is over.
    await act(async () => {
      steps[0].answer(appliedOf({ province: DA_NANG }));
    });
    await sortBy("rent-asc");

    expect(steps.map((step) => step.href)).toEqual([
      "/rentals/long-term?province=48&rent-from=9000000&rent-to=1000000",
      "/rentals/long-term?province=48&sort=rent-asc",
    ]);
  });

  // SV-470: Back ends the wait without the answer, with the applied search of before.
  it("searchTargetProvider_backWhileWaiting_boxesShowTheAppliedSearch", async () => {
    const applied = appliedOf({ province: DA_NANG });
    const steps = open(applied);
    const values = () => ["Tỉnh/thành", "Xếp theo"].map((name) => (screen.getByRole("combobox", { name }) as HTMLSelectElement).value);
    const back = () => act(async () => page.show(Promise.resolve(applied)));

    await sortBy("rent-asc");
    expect(values()).toEqual(["48", "rent-asc"]);
    await back();
    expect(values()).toEqual(["48", ""]);

    await act(async () => {
      fireEvent.change(screen.getByRole("combobox", { name: "Tỉnh/thành" }), { target: { value: "01" } });
    });
    expect(values()).toEqual(["01", ""]);
    await back();
    expect(values()).toEqual(["48", ""]);
    expect(steps).toHaveLength(2);
  });

  it("searchTargetProvider_wardTickedWhileWaiting_staysWhenTheAddressDoes", async () => {
    // listing-search E07-S9 spec 3.7: the wards take the applied ones when the applied address changes, and an inverted
    // pair changes none; the amounts take theirs when the answer shows.
    const applied = appliedOf({ province: DA_NANG });
    const steps = open(applied);
    type("Từ", "9.000.000");
    type("Đến", "1.000.000");
    await apply();
    // Awaited: after a synchronous `act` during a wait, the test's React never shows the answer.
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: "Phường Hải Châu" }));
    });
    await act(async () => steps[0].answer(applied));

    expect((screen.getByRole("checkbox", { name: "Phường Hải Châu" }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole("textbox", { name: "Từ" }) as HTMLInputElement).value).toBe("");
  });

  it("searchTargetProvider_typedRentNotApplied_sortLeavesItOut", async () => {
    const steps = open(appliedOf({ province: DA_NANG, rentFrom: 2_000_000 }));

    // An amount typed, "Áp dụng" not pressed: the sort takes the applied rents alone.
    type("Đến", "8.000.000");
    await sortBy("rent-desc");

    expect(steps.map((step) => step.href)).toEqual(["/rentals/long-term?province=48&rent-from=2000000&sort=rent-desc"]);
  });
});
