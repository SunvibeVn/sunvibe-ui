import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionSnapshot } from "@/features/auth/client";
import { tabDrafts } from "@/features/lead-shared/client";
import en from "@/i18n/messages/en.json";

import { contextOf } from "../../lib/checklist/correction-rule";
import { A, emptyContent, viewOf } from "../../lib/checklist/fixtures.test-support";
import { NO_LOCKS } from "../../lib/checklist/page-state";

vi.mock("@/features/auth/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/auth/client")>()),
  useSession: (): SessionSnapshot => ({ status: "signed-in", user: { userId: A } }) as SessionSnapshot,
}));

import { ChecklistProvider } from "./checklist-context";
import { IdentificationPanel } from "./identification-panel";
import { pageController } from "./media-fixtures.test-support";

const VIEW = viewOf(emptyContent("PARTS"));

/** G1 with the spaces P1 and P2, and the save it would send. */
function openG1() {
  const save = vi.fn(() => Promise.resolve({ kind: "saved" as const }));
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <ChecklistProvider value={pageController({ view: VIEW, ctx: contextOf(VIEW), locks: NO_LOCKS, save: save as never })}>
        <IdentificationPanel />
      </ChecklistProvider>
    </NextIntlClientProvider>,
  );
  return save;
}
const codes = () => screen.getAllByRole<HTMLInputElement>("textbox", { name: /^Code/ });
const typeCode = (space: 0 | 1, value: string) => fireEvent.change(codes()[space], { target: { value } });
const pressSave = () =>
  act(async () => void fireEvent.click(within(screen.getByRole("region", { name: /^G1/ })).getByRole("button", { name: "Save" })));
/** What the field says of itself, its hint included. */
const said = (field: HTMLElement) =>
  (field.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");

beforeEach(() => {
  tabDrafts.resetFor(null);
  Element.prototype.scrollIntoView = () => undefined;
});
afterEach(() => tabDrafts.resetFor(null));

describe("IdentificationPanel: the code of a space (amendment SV-445)", () => {
  it.each([
    ["Tòa A", "Another space already has this code. Upper or lower case, repeated spaces and the place of a tone mark make no difference."],
    ["01/2026/0101", "This code looks like it holds a phone number. Write another code."],
    ["-", "Use at least one letter or digit."],
  ])("save_ofARefusedCode_saysWhyAtItsFieldAndSendsNothing: %s", async (code, text) => {
    const save = openG1();
    expect(said(codes()[1])).toContain("with at least one letter or digit");
    typeCode(0, "Toà A");
    typeCode(1, code);
    await pressSave();

    expect(said(codes()[1])).toContain(text);
    expect(codes()[1].getAttribute("aria-invalid")).toBe("true");
    expect(codes()[0].getAttribute("aria-invalid")).not.toBe("true");
    expect(save).not.toHaveBeenCalled();

    typeCode(1, "Tòa B");
    await pressSave();
    expect(save).toHaveBeenCalledTimes(1);
  });
});
