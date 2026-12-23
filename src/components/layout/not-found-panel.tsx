import Link from "next/link";

import { Logo } from "@/components/brand/logo";
import { buttonClass } from "@/components/ui/button";

export type NotFoundTexts = { title: string; message: string; home: string };

/** A second way out of the answer, after "Về trang chủ" (listing-search E07-S8 spec 3.8: the search page). */
export type NotFoundSearchLink = { href: string; label: string };

/**
 * The body of the site's 404 page in one language (marketing-landing SV-250). With `search`, its link follows the home
 * link as a secondary button, without a prefetch (the search page reads the list); without it the markup is as before.
 */
export function NotFoundPanel({ texts, lang, search }: { texts: NotFoundTexts; lang: "vi" | "en"; search?: NotFoundSearchLink }) {
  const home = (
    <Link href="/" className={buttonClass({ variant: "primary" })}>
      {texts.home}
    </Link>
  );
  return (
    <div lang={lang} className="mx-auto flex w-full max-w-lg flex-col items-center gap-6 text-center">
      <Logo tone="image" size="lg" />
      <div className="space-y-3">
        <h1 className="font-serif text-heading leading-[1.35] font-normal tracking-tight text-ink sm:text-3xl">{texts.title}</h1>
        <p className="text-body text-ink-muted">{texts.message}</p>
      </div>
      {search ? (
        <div className="flex flex-wrap items-center justify-center gap-3">
          {home}
          <Link href={search.href} prefetch={false} className={buttonClass({ variant: "secondary" })}>
            {search.label}
          </Link>
        </div>
      ) : (
        home
      )}
    </div>
  );
}
