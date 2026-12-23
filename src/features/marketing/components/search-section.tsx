import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { type ReactNode, Suspense } from "react";
import { publicEnv } from "@/config/public-env";

const LINK =
  "whitespace-nowrap underline underline-offset-2 hover:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/**
 * The room the place form takes, kept while it waits for its catalog read (V9-19 spec 5.3): stacked below 900 px, the
 * box of two 52 px fields (54 px from 760 px) over the button; from 900 px one row of 56 px.
 */
const FORM_ROOM = "mx-auto w-full max-w-[900px] min-h-[171px] tablet:min-h-[177px] compact:min-h-14";

type SearchSectionProps = {
  /** Wraps the account line; the page passes the visitors-only condition (`GuestOnly`). */
  wrapAccount?: (line: ReactNode) => ReactNode;
  /** The place form (listing-search E07-S8 spec 3.6), between the title and the account line; it may show nothing. */
  form?: ReactNode;
};

/**
 * The home search section (marketing-landing home V9-19 spec 2.2): the serif italic title, the place form when the page
 * gives one (listing-search E07-S8 spec 3.6: no sort control) in its own Suspense hole, whose fallback is an empty box
 * of the form's height hidden from assistive technology, and, for a visitor, the account line with its two links, or only the log-in one while
 * the build has sign-up closed (SV-136).
 */
export async function SearchSection({ wrapAccount = (line) => line, form }: SearchSectionProps) {
  const t = await getTranslations("Home");
  const line = (
    <p className="mx-auto mt-5 max-w-[900px] text-center text-meta font-medium text-balance text-ink sm:text-small">
      {t.rich(publicEnv.signUpOpen ? "search.account" : "search.accountSignUpClosed", {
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
      {form === undefined ? null : <Suspense fallback={<div aria-hidden className={FORM_ROOM} />}>{form}</Suspense>}
      {wrapAccount(line)}
    </section>
  );
}
