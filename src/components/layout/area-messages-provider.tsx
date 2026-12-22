"use client";

import { type Messages, NextIntlClientProvider, useLocale, useMessages } from "next-intl";
import { type ReactNode, useMemo } from "react";

type AreaMessagesProviderProps = { messages: Partial<Messages>; children: ReactNode };

/**
 * Adds an area's own texts to the ones the layouts above it send (src/i18n/area-messages.server.ts, SV-026). A plain
 * NextIntlClientProvider would replace them, so the area would have to send the shared texts a second time.
 */
export function AreaMessagesProvider({ messages, children }: AreaMessagesProviderProps) {
  const locale = useLocale();
  const inherited = useMessages();
  const merged = useMemo(() => ({ ...inherited, ...messages }), [inherited, messages]);

  return (
    <NextIntlClientProvider locale={locale} messages={merged}>
      {children}
    </NextIntlClientProvider>
  );
}
