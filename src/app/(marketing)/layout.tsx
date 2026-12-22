import { AreaMessagesProvider } from "@/components/layout/area-messages-provider";
import { SiteShell } from "@/components/layout/site-shell";
import { UserMenu } from "@/features/auth/public";
import { WorkspaceLink } from "@/features/workspace/public";
import { messagesFor } from "@/i18n/area-messages.server";

export default function MarketingLayout({ children }: LayoutProps<"/">) {
  return (
    // Around the frame, so that the header can hold a form of these pages too.
    <AreaMessagesProvider messages={messagesFor("public-site")}>
      <SiteShell
        publicBaseText
        headerActions={
          <>
            <WorkspaceLink />
            <UserMenu />
          </>
        }
      >
        {children}
      </SiteShell>
    </AreaMessagesProvider>
  );
}
