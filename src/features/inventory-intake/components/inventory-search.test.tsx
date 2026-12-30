import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import en from "@/i18n/messages/en.json";

import type { InventorySearchQuery } from "../types";

const searchInventory = vi.hoisted(() => vi.fn());
vi.mock("../services/intake-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/intake-api")>()),
  searchInventory,
}));

import { type IntakeController, IntakeProvider } from "./intake-context";
import { InventorySearch } from "./inventory-search";

const nothing = () => undefined;
const CONTROLLER: IntakeController = {
  leadId: "L1",
  wardCode: "20194",
  block: {},
  viewer: {} as IntakeController["viewer"],
  epoch: 0,
  busy: false,
  setBusy: nothing,
  reload: async () => undefined,
  apply: nothing,
  leave: nothing,
  notify: nothing,
  visit: () => 0,
};
const asked = () => searchInventory.mock.calls.map(([, query]) => query as InventorySearchQuery);

async function search(label: "Property code" | "Address or name", value: string) {
  fireEvent.change(screen.getByRole("textbox", { name: label }), { target: { value } });
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Search" })));
}

describe("InventorySearch: what goes into the address (property-create intake spec 4.7)", () => {
  beforeEach(() => {
    searchInventory.mockReset().mockResolvedValue({ ok: true, data: { items: [], page: 0, size: 20, totalElements: 0 } });
    render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
        <IntakeProvider value={CONTROLLER}>
          <InventorySearch startCode="" pickedId="" onPick={nothing} />
        </IntakeProvider>
      </NextIntlClientProvider>,
    );
  });

  it.each([
    ["Property code", "This looks like it holds a phone number. Check the property code."],
    ["Address or name", "This looks like it holds a phone number. Search for a shorter part of the address."],
  ] as const)("%s: a number parted by slashes is refused at the field, and nothing is asked", async (label, message) => {
    await search(label, "0905/123/456");
    expect(asked()).toEqual([]);
    expect(screen.getByRole("textbox", { name: label }).getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText(message)).toBeTruthy();
  });

  it("a property code and an address are asked for as typed", async () => {
    await search("Address or name", "120/84 Lê Lợi");
    await search("Property code", "SV-HOU-000123");
    expect(asked()).toEqual([{ q: "120/84 Lê Lợi", page: 0 }, { propertyCode: "SV-HOU-000123" }]);
  });
});
