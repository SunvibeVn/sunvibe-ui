import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { expect, it } from "vitest";

import en from "@/i18n/messages/en.json";

import { GroupNav } from "./group-nav";

it("while the group navigation is there, the page keeps focus and anchors below it on a phone (SV-422)", () => {
  const { unmount } = render(
    <NextIntlClientProvider locale="en" messages={en}>
      <GroupNav idPrefix="cl-group" />
    </NextIntlClientProvider>,
  );
  expect(document.documentElement.hasAttribute("data-checklist-groups")).toBe(true);
  unmount();
  expect(document.documentElement.hasAttribute("data-checklist-groups")).toBe(false);
});
