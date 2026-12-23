import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionSnapshot } from "@/features/auth/client";
import { tabDrafts } from "@/features/lead-shared/client";

import { contextOf } from "../../lib/checklist/correction-rule";
import { A, B, emptyContent, ownerMeta, sourced, viewOf } from "../../lib/checklist/fixtures.test-support";
import { NO_LOCKS } from "../../lib/checklist/page-state";
import { unitKey } from "../../lib/checklist/units";

vi.mock("@/features/auth/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/auth/client")>()),
  useSession: (): SessionSnapshot => ({ status: "signed-in", user: { userId: A } }) as SessionSnapshot,
}));

import { inChecklist, pageController } from "./media-fixtures.test-support";
import { usePanel } from "./use-panel";

const RULES = unitKey.commonTerm("houseRules");
const HEARD = sourced("VALUE", "No smoking", "OWNER_STATED", { confirmedOn: "2026-10-20", receivedByUserId: B, relayBasis: "Told in the office" });

/** G8 with house rules that B heard, edited by A one change after the other. */
function openTerms() {
  const content = emptyContent("PARTS");
  Object.assign(content.terms.common ?? {}, { houseRules: { ...HEARD, meta: ownerMeta(B, "2026-10-20", B) } });
  const view = viewOf(content);
  const page = pageController({ view, ctx: contextOf(view), locks: NO_LOCKS });
  const wrapper = ({ children }: { children: ReactNode }) => inChecklist(children, null, page);
  const { result } = renderHook(() => usePanel("terms"), { wrapper });
  const unit = () => result.current.units.get(RULES) as Record<string, unknown>;
  return {
    unit,
    edits: () => result.current.edits,
    edit: (patch: Record<string, unknown>) => act(() => result.current.setUnit(RULES, { ...unit(), ...patch })),
    discard: () => act(() => result.current.clearDraft()),
  };
}

beforeEach(() => tabDrafts.resetFor(null));
afterEach(() => tabDrafts.resetFor(null));

describe("usePanel, how a statement reached the person (survey-checklist A-18)", () => {
  it("relay_typedThroughTheStoredValue_isTheTypedText", () => {
    const panel = openTerms();
    panel.edit({ value: "No smoking in rooms" });
    panel.edit({ relayBasis: "Her message" });
    panel.edit({ value: "No smoking " });
    expect(panel.edits()).toEqual({});
    panel.edit({ value: "No smoking indoors" });
    expect(panel.unit()).toMatchObject({ value: "No smoking indoors", relayBasis: "Her message" });
  });

  it("relay_discardedEdits_takeTheTypedTextAlong", () => {
    const panel = openTerms();
    panel.edit({ value: "No smoking in rooms", relayBasis: "Her message" });
    panel.edit({ value: "No smoking" });
    panel.discard();
    panel.edit({ value: "No smoking indoors" });
    expect(panel.unit()).toMatchObject({ value: "No smoking indoors", relayBasis: "Told in the office" });
  });
});
