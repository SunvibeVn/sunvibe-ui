import type { Metadata } from "next";
import { Noto_Sans, Noto_Serif } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getLocale } from "next-intl/server";
import { TestEnvironmentNotice } from "@/components/layout/test-environment-notice";
import { siteConfig } from "@/config/site";
import { SessionProvider } from "@/features/auth/public";
import { DraftSessionSync } from "@/features/lead-shared/session-sync";
import { messagesFor } from "@/i18n/area-messages.server";
import "./globals.css";

// V9-19 typography uses both Latin and Vietnamese subsets.
const notoSans = Noto_Sans({
  variable: "--font-noto-sans",
  weight: ["400", "500", "600"],
  subsets: ["latin", "vietnamese"],
  display: "swap",
});

const notoSerif = Noto_Serif({
  variable: "--font-noto-serif",
  weight: "400",
  style: ["normal", "italic"],
  subsets: ["latin", "vietnamese"],
  display: "swap",
  preload: false,
});

// Share images come from opengraph-image.jpg and twitter-image.jpg in this
// folder, which Next.js adds to the <head> automatically.
export const metadata: Metadata = {
  metadataBase: new URL(siteConfig.url),
  title: { default: siteConfig.title, template: `%s | ${siteConfig.metadataName}` },
  description: siteConfig.description,
  openGraph: {
    type: "website",
    // No `url` here: with it, Next treats the metadata of every dynamic-route page (workspace lead detail) as runtime
    // data and the build fails (Cache Components, "runtime data in generateMetadata()").
    siteName: siteConfig.metadataName,
    title: siteConfig.title,
    description: siteConfig.description,
    locale: siteConfig.locale,
  },
  twitter: {
    card: "summary_large_image",
    title: siteConfig.title,
    description: siteConfig.description,
  },
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // One app-wide locale (vi, D-15); lang follows it (ADR-008).
  const locale = await getLocale();

  return (
    <html
      lang={locale}
      suppressHydrationWarning
      className={`${notoSans.variable} ${notoSerif.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <NextIntlClientProvider messages={messagesFor("root")}>
          <SessionProvider>
            {/* Drops the workspace drafts on any sign-out or user change, wherever it happens (SEC-M2). */}
            <DraftSessionSync />
            {children}
          </SessionProvider>
        </NextIntlClientProvider>
        {/* Every host but www: the test-environment banner, after the page and stuck to the bottom of the window (W35a
            Task U1). Nothing on www. */}
        <TestEnvironmentNotice siteUrl={siteConfig.url} />
      </body>
    </html>
  );
}
