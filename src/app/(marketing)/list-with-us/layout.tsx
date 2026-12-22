import { AreaMessagesProvider } from "@/components/layout/area-messages-provider";
import { messagesFor } from "@/i18n/area-messages.server";

/** Sends the texts of the owner intake form to this page and its error page only (SV-026). */
export default function ListWithUsLayout({ children }: LayoutProps<"/list-with-us">) {
  return <AreaMessagesProvider messages={messagesFor("list-with-us")}>{children}</AreaMessagesProvider>;
}
