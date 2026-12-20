import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

const LINK =
  "whitespace-nowrap underline underline-offset-2 hover:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

type SearchSectionProps = {
  /** Wraps the account line; the page passes the visitors-only condition (`GuestOnly`). */
  wrapAccount?: (line: ReactNode) => ReactNode;
};

/**
 * The home search section (marketing-landing home V9-19 spec 2.2): the serif italic title and, for a visitor, the account
 * line with its two links. No search form, select or sort control until the search work builds one (OP-1 a, spec 5.3).
 */
export async function SearchSection({ wrapAccount = (line) => line }: SearchSectionProps) {
  const t = await getTranslations("Home");
  const line = (
    <p className="mx-auto mt-5 max-w-[900px] text-center text-meta font-medium text-balance text-ink sm:text-small">
      {t.rich("search.account", {
        signUp: (chunks) => (
          <Link href="/sign-up" className={LINK}>
            {chunks}
          </Link>
        ),
        logIn: (chunks) => (
          <Link href="/login" className={LINK}>
            {chunks}
          </Link>
        ),
      })}
    </p>
  );

  return (
    <section
      id="home-search"
      aria-labelledby="home-search-title"
      className="mx-auto mt-[22px] w-full max-w-site px-(--layout-gutter) tablet:mt-8"
    >
      <h2
        id="home-search-title"
        className="mb-[13px] text-center font-serif text-[2rem] leading-[1.35] font-normal tracking-[-0.025em] text-balance text-ink italic tablet:mb-[18px]"
      >
        {t("search.title")}
      </h2>
      {wrapAccount(line)}
    </section>
  );
}
