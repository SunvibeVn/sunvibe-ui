import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import type { SessionSnapshot } from "@/features/auth/client";

// The edge only: the session of this tab, read where RequireRole and the entry links read it (E06S4-P14).
const { session } = vi.hoisted(() => ({ session: { current: { status: "signed-out", user: null } as SessionSnapshot } }));

vi.mock("@/features/auth/session/use-session", () => ({ useSession: (): SessionSnapshot => session.current }));

import { WorkspaceLink } from "./workspace-link";

const signedIn = (roles: string[]): SessionSnapshot => ({
  status: "signed-in",
  user: {
    userId: "u-1",
    fullName: "Lan Nguyen",
    username: null,
    roles,
    phoneVerified: true,
    emailVerified: true,
    requiredAction: null,
  },
});

// No message file: the workspace reads no Vietnamese messages (W14-20, messages.test.ts), and what this pin holds is
// whether the link shows and where it leads, not its words. The link's text is its message key.
function renderLink(snapshot: SessionSnapshot) {
  session.current = snapshot;
  return render(
    <NextIntlClientProvider
      locale="vi"
      messages={{}}
      onError={() => undefined}
      getMessageFallback={({ key }) => `message:${key}`}
      timeZone="Asia/Ho_Chi_Minh"
    >
      <WorkspaceLink />
    </NextIntlClientProvider>,
  );
}

describe("WorkspaceLink: the public header's way into the workspace, unchanged by E06-S4 (E06S4-D16, pin (a))", () => {
  it("workspaceLink_staffSeesLinkOthersPlaceholder", () => {
    const staff = renderLink(signedIn(["SALE"]));
    const link = screen.getByRole("link", { name: "message:link" });
    expect(link.getAttribute("href")).toBe("/workspace/owner-leads");
    const reservedWidth = [...link.classList].filter((name) => /^(max-sm:)?w-/.test(name));
    expect(reservedWidth).toEqual(["w-24", "max-sm:w-11"]);
    staff.unmount();

    const otherSessions: SessionSnapshot[] = [
      signedIn(["CUSTOMER"]),
      signedIn(["LISTING_REVIEWER"]),
      { status: "signed-out", user: null },
      { status: "restoring", user: null },
    ];
    for (const snapshot of otherSessions) {
      const { container, unmount } = renderLink(snapshot);
      expect(screen.queryByRole("link")).toBeNull();
      const placeholder = container.querySelector("span[aria-hidden='true']");
      expect(placeholder?.textContent).toBe("");
      expect([...placeholder!.classList]).toEqual(expect.arrayContaining(reservedWidth));
      unmount();
    }
  });

  it("workspaceLink_saleSignedIn_linkToOwnerLeads: a signed-in SALE sees the link, leading to the lead list", () => {
    renderLink(signedIn(["SALE"]));

    const link = screen.getByRole("link", { name: "message:link" });
    expect(link.getAttribute("href")).toBe("/workspace/owner-leads");
  });

  it("workspaceLink_customerReviewerOnlyOrSignedOut_none: a CUSTOMER, a user whose only role is LISTING_REVIEWER and a signed-out visitor see no link", () => {
    for (const snapshot of [signedIn(["CUSTOMER"]), signedIn(["LISTING_REVIEWER"]), { status: "signed-out", user: null } as SessionSnapshot]) {
      const { unmount } = renderLink(snapshot);
      expect(screen.queryByRole("link")).toBeNull();
      expect(screen.queryByText("message:link")).toBeNull();
      unmount();
    }
  });
});
