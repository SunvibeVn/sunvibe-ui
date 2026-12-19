import Link from "next/link";

import { Logo } from "@/components/brand/logo";
import { buttonClass } from "@/components/ui/button";

export type NotFoundTexts = { title: string; message: string; home: string };

/** The body of the site's 404 page in one language (marketing-landing SV-250). */
export function NotFoundPanel({ texts, lang }: { texts: NotFoundTexts; lang: "vi" | "en" }) {
  return (
    <div lang={lang} className="mx-auto flex w-full max-w-lg flex-col items-center gap-6 text-center">
      <Logo tone="image" size="lg" />
      <div className="space-y-3">
        <h1 className="font-serif text-heading leading-[1.35] font-normal tracking-tight text-ink sm:text-3xl">{texts.title}</h1>
        <p className="text-body text-ink-muted">{texts.message}</p>
      </div>
      <Link href="/" className={buttonClass({ variant: "primary" })}>
        {texts.home}
      </Link>
    </div>
  );
}
