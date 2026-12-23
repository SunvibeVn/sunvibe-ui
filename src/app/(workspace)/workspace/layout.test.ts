import { readdirSync } from "node:fs";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { WorkspaceMessagesProvider } from "@/components/layout/workspace-messages-provider";
import { englishSessionTexts, RequireSession } from "@/features/auth/client";
import { WorkspaceDocument, WorkspaceShell } from "@/features/workspace";
import * as agreementPage from "./brokerage-agreements/[agreementId]/page";
import * as agreementsPage from "./brokerage-agreements/page";
import * as casePage from "./inventory-cases/[caseId]/page";
import * as casesPage from "./inventory-cases/page";
import WorkspaceLayout, { metadata } from "./layout";
import * as listingPage from "./listings/[listingId]/page";
import * as reviewPage from "./listings/[listingId]/revisions/[revisionNo]/review/page";
import * as listingsPage from "./listings/page";
import * as reconfirmationsPage from "./listings/reconfirmations/page";
import * as reviewsPage from "./listings/reviews/page";
import * as intakePage from "./owner-leads/[leadId]/inventory-intake/page";
import * as leadDetailPage from "./owner-leads/[leadId]/page";
import * as checklistPage from "./owner-leads/[leadId]/survey-checklists/[checklistId]/page";
import * as leadListPage from "./owner-leads/page";
import * as workspacePage from "./page";
import * as territoriesPage from "./settings/territories/page";
import * as surveysPage from "./surveys/page";

type Props = { children?: ReactNode; [key: string]: unknown };

function element(node: unknown): ReactElement<Props> {
  if (!isValidElement<Props>(node)) throw new Error("not a React element");
  return node;
}

describe("workspace layout: English subtree (W14-23, spec 5.1)", () => {
  const page = "page";
  const root = element(WorkspaceLayout({ children: page, params: Promise.resolve({}) } as LayoutProps<"/workspace">));

  it("wraps the workspace in lang=en", () => {
    expect(root.type).toBe("div");
    expect(root.props.lang).toBe("en");
  });

  it("puts the English texts around the shell, and passes none of them as a prop", () => {
    const provider = element(root.props.children);
    expect(provider.type).toBe(WorkspaceMessagesProvider);
    // A prop from a Server Component is written into every page, twice when the page is rendered per request (SV-412).
    expect(Object.keys(provider.props)).toEqual(["children"]);
    const shell = element(provider.props.children);
    expect(shell.type).toBe(WorkspaceShell);
    expect(shell.props.children).toBe(page);
  });

  it("has the generic English title", () => {
    expect(metadata.title).toBe("Workspace");
  });
});

describe("workspace pages opt out of instant-navigation validation", () => {
  // The shell renders a page only once the browser has the session, so the server never renders one and Next reports
  // every workspace page as a dropped segment unless it sets `instant = false`.
  const pages: Record<string, { instant?: unknown }> = {
    "page.tsx": workspacePage,
    "brokerage-agreements/page.tsx": agreementsPage,
    "brokerage-agreements/[agreementId]/page.tsx": agreementPage,
    "inventory-cases/page.tsx": casesPage,
    "inventory-cases/[caseId]/page.tsx": casePage,
    "listings/[listingId]/page.tsx": listingPage,
    "listings/[listingId]/revisions/[revisionNo]/review/page.tsx": reviewPage,
    "listings/page.tsx": listingsPage,
    "listings/reconfirmations/page.tsx": reconfirmationsPage,
    "listings/reviews/page.tsx": reviewsPage,
    "owner-leads/page.tsx": leadListPage,
    "owner-leads/[leadId]/page.tsx": leadDetailPage,
    "owner-leads/[leadId]/inventory-intake/page.tsx": intakePage,
    "owner-leads/[leadId]/survey-checklists/[checklistId]/page.tsx": checklistPage,
    "settings/territories/page.tsx": territoriesPage,
    "surveys/page.tsx": surveysPage,
  };

  it("checks every page of the workspace", () => {
    const found = readdirSync(new URL(".", import.meta.url), { recursive: true, encoding: "utf8" })
      .map((file) => file.replaceAll("\\", "/"))
      .filter((file) => file.endsWith("page.tsx"));
    expect(found.sort()).toEqual(Object.keys(pages).sort());
  });

  it.each(Object.entries(pages))("%s sets instant = false", (_file, page) => {
    expect(page.instant).toBe(false);
  });
});

describe("WorkspaceShell session screens (W14-20, Review Focus 4)", () => {
  it("gives RequireSession the English session texts, inside the document check of SM-FE-06", () => {
    const document = element(WorkspaceShell({ children: "page" }));
    expect(document.type).toBe(WorkspaceDocument);
    const session = element(document.props.children);
    expect(session.type).toBe(RequireSession);
    expect(session.props.texts).toBe(englishSessionTexts);
  });
});
