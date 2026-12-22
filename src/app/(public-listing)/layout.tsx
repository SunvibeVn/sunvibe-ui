import { AreaMessagesProvider } from "@/components/layout/area-messages-provider";
import { SiteShell } from "@/components/layout/site-shell";
import { UserMenuPanel } from "@/features/auth/public";
import { WorkspaceLink } from "@/features/workspace/public";
import { messagesFor } from "@/i18n/area-messages.server";

// The site frame of the public listing pages (listing-detail E07-S1 spec E07S1-D14): the frame of (marketing), with the
// header's sign-in item read in the browser, so that nothing here reads the request and the page stays static.
export default function PublicListingLayout({ children }: LayoutProps<"/">) {
  return (
    // Around the frame, so that the header can hold a form of these pages too.
    <AreaMessagesProvider messages={messagesFor("public-site")}>
      <SiteShell
        publicBaseText
        headerActions={
          <>
            <WorkspaceLink />
            <UserMenuPanel />
          </>
        }
      >
        {children}
      </SiteShell>
    </AreaMessagesProvider>
  );
}
