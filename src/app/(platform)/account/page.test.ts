import { readdirSync } from "node:fs";
import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";

import { AccountOverview } from "@/features/auth";
import { ConfirmationsAccountCard } from "@/features/inventory-intake/client";
import { WorkspaceAccountCard } from "@/features/workspace";

import AccountPage from "./page";

describe("the account page (brokerage-agreement E05-S11, US-2 AC-2, UF-6)", () => {
  it("accountPage_cards_noAgreements: the account holds the property confirmations and the workspace card, and no card of the brokerage agreements", () => {
    const root = AccountPage() as ReactElement<{ children: ReactNode }>;
    const overview = Children.toArray(root.props.children).find(
      (child): child is ReactElement<{ children: ReactNode }> => isValidElement(child) && child.type === AccountOverview,
    );
    const cards = Children.toArray(overview?.props.children).map((card) => (isValidElement(card) ? card.type : card));
    expect(cards).toEqual([ConfirmationsAccountCard, WorkspaceAccountCard]);
  });

  it("accountRoutes_noBrokerageAgreements: no route answers under /account/brokerage-agreements, so the address is not found", () => {
    const routes = readdirSync(new URL(".", import.meta.url), { withFileTypes: true });
    const folders = routes.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    // A dynamic or catch-all folder here would answer the address too.
    expect(folders.sort()).toEqual(["email", "property-confirmations"]);
  });
});
