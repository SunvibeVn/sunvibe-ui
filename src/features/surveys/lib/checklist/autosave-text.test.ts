import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import en from "@/i18n/messages/en.json";

import type { Held } from "./autosave-flow";
import { autosaveText } from "./autosave-text";

const translator = createTranslator({ locale: "en", messages: en, namespace: "OwnerLeads" });
const held = (reason: Held["reason"], count = 1): Held => ({ reason, count });
type State = Parameters<typeof autosaveText>[0]["state"];
const textOf = (state: State, of: Held | null = null) => {
  const text = autosaveText({ state, held: of });
  return text === null ? null : translator(text.key, { count: text.count ?? 0 });
};

describe("what a group says about its automatic saves (survey-checklist autosave spec, section 5)", () => {
  it.each([
    ["sending", null, "Saving…"],
    ["session", null, "Not saved. We couldn't reach the server to restore your session. We keep trying; you can also choose “Try again” above."],
    ["network", null, "Not saved yet. We keep trying while this page is on screen."],
    ["refused", null, "Not saved: the server did not accept this group. Choose Save to try again."],
    ["waiting", held("correction"), "Not saved yet: a change needs a correction. Choose Save."],
    ["waiting", held("cascade"), "Not saved yet: a space was removed or the rental scope changed. Choose Save."],
    ["waiting", held("risks"), "Not saved yet: choose “None seen” if there are no risks, or add the risk."],
    ["waiting", held("group"), "Not saved yet: something in this group needs a look. Choose Save to see what."],
    ["waiting", held("invalid", 1), "Not saved yet: 1 entry is not complete. Choose Save to see where."],
    ["waiting", held("invalid", 2), "Not saved yet: 2 entries are not complete. Choose Save to see where."],
    ["waiting", held("number"), "Not saved yet: a text may hold part of a phone number. Change it, or choose Save to store it as it is."],
    ["waiting", held("other"), "Not saved yet: it is saved when you leave this group."],
    ["waiting", null, null],
  ] as const)("text_eachSituation_hasItsKey: %s %o", (state, of, text) => {
    expect(textOf(state, of)).toBe(text);
  });

  it.each(["sending", "session", "network", "refused"] as const)("text_several_firstOfTheOrder: %s", (state) => {
    expect(textOf(state, held("correction"))).toBe(textOf(state));
  });
});
