import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { type ReactNode, Suspense } from "react";
import { publicEnv } from "@/config/public-env";

const LINK =
  "whitespace-nowrap underline underline-offset-2 hover:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/**
 * The room the home form takes, kept while it waits for the address and its catalog (listing-search E07-S9 spec 6.3):
 * its width, and its height at each width. Below 760 px the box of two 52 px fields and its 2 px edge, a 10 px gap and
 * the 52 px button (168 px); from 760 px the 56 px box of the two fields side by side, a 12 px gap and the 56 px button
 * (124 px); from 901 px one row of 56 px; on a small phone (at most 350 by 650 px) two 48 px fields, an 8 px gap and a
 * 48 px button (154 px).
 */
const FORM_ROOM =
  "mx-auto w-[94.5%] max-w-[850.5px] min-h-[168px] tablet:min-h-[124px] compact:min-h-14 [@media(max-width:350px)_and_(max-height:650px)]:min-h-[154px]";

type SearchSectionProps = {
  /** Wraps the account line; the page passes the visitors-only condition (`GuestOnly`). */
  wrapAccount?: (line: ReactNode) => ReactNode;
  /** The home form (listing-search E07-S9 spec 3.2), between the title and the account line; it may show nothing. */
  form?: ReactNode;
};

/**
 * The home search section (marketing-landing home V9-19 spec 2.2): the serif italic title, the place form when the page
 * gives one (listing-search E07-S8 spec 3.6: no sort control) in its own Suspense hole, whose fallback is an empty box
 * of the form's height hidden from assistive technology, and, for a visitor, the account line with its two links, or only
 * the log-in one while the build has sign-up closed (SV-136).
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
