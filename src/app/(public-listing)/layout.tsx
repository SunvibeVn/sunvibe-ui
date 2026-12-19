import { SiteShell } from "@/components/layout/site-shell";
import { UserMenuPanel } from "@/features/auth/public";
import { WorkspaceLink } from "@/features/workspace/public";

// The site frame of the public listing pages (listing-detail E07-S1 spec E07S1-D14): the frame of (marketing), with the
// header's sign-in item read in the browser, so that nothing here reads the request and the page stays static.
export default function PublicListingLayout({ children }: LayoutProps<"/">) {
  return (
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
  );
}
