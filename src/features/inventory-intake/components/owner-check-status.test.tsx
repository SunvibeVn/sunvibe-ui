import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { IntakeBlock } from "../types";

import { renderStep } from "./intake-page.test-support";
import { OwnerCheckStatus } from "./owner-check-status";

describe.each<[string, Partial<IntakeBlock>]>([
  ["without ownerPath", {}],
  ["with ownerPath ACCOUNT", { ownerPath: "ACCOUNT", paperOwner: null }],
])("OwnerCheckStatus of an account row %s", (_name, path) => {
  it("ownerCheckStatus_threeStates_wordsOfToday", () => {
    const shown = () => screen.getByRole("region", { name: "Owner check" }).textContent;
    const { read } = renderStep(<OwnerCheckStatus />, { block: { ownerCheck: "NONE", ...path } });
    expect(shown()).toBe("Owner checkNo owner check yet.");
    read({ block: { ownerCheck: "REQUIRED", ...path } });
    expect(shown()).toBe("Owner checkA manager has to call the owner before this goes on.");
    read({ block: { ownerCheck: "DONE", ...path } });
    expect(shown()).toBe("Owner checkThe manager's owner check is done.");
  });
});
