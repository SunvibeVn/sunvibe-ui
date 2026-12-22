import { AreaMessagesProvider } from "@/components/layout/area-messages-provider";
import { SiteShell } from "@/components/layout/site-shell";
import { UserMenu } from "@/features/auth/public";
import { WorkspaceLink } from "@/features/workspace/public";
import { messagesFor } from "@/i18n/area-messages.server";

export default function MarketingLayout({ children }: LayoutProps<"/">) {
  return (
    <SiteShell
      publicBaseText
      headerActions={
        <>
          <WorkspaceLink />
          <UserMenu />
        </>
      }
    >
      <AreaMessagesProvider messages={messagesFor("public-site")}>{children}</AreaMessagesProvider>
    </SiteShell>
  );
}
