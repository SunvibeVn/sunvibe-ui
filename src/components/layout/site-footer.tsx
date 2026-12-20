import Link from "next/link";
import { createTranslator } from "next-intl";

import { Logo } from "@/components/brand/logo";
import { publicEnv } from "@/config/public-env";
import { siteConfig } from "@/config/site";
import en from "@/i18n/messages/en.json";
import vi from "@/i18n/messages/vi.json";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

export function SiteFooter({ language = "vi" }: { language?: "vi" | "en" } = {}) {
  const t = createTranslator({
    locale: language,
    messages: { SiteFooter: language === "en" ? en.SiteFooter : vi.SiteFooter },
    namespace: "SiteFooter",
  });

  return (
    <footer lang={language} className="mx-auto mt-8 w-full max-w-site border-t border-line bg-page px-(--layout-gutter) pb-6 text-ink-muted tablet:mt-10">
      <div className="grid grid-cols-2 gap-x-4 gap-y-5 py-6 tablet:grid-cols-[minmax(0,1.4fr)_repeat(2,minmax(0,1fr))] tablet:gap-7 tablet:py-7">
        <div className="col-span-full tablet:col-span-1">
          <Link href="/" aria-label={`${siteConfig.name} home`} className={`inline-flex items-center ${FOCUS}`}>
            <Logo tone="image" imageSizeClassName="h-auto w-[118px] tablet:w-[140px]" />
          </Link>
          <p className="mt-2 text-meta">{t("tagline")}</p>
          <p className="mt-1 text-footer">{siteConfig.name}</p>
        </div>
        {publicEnv.listingPublicReadEnabled && (
          <nav aria-label={t("support")}>
            <h2 className="mb-2 text-meta font-semibold text-ink">{t("support")}</h2>
            <ul>
              <li>
                <Link
                  href="/#home-listings"
                  className={`inline-flex min-h-8 items-center text-footer underline-offset-2 hover:text-ink hover:underline tablet:text-meta ${FOCUS}`}
                >
                  {t("findApartments")}
                </Link>
              </li>
            </ul>
          </nav>
        )}
        {/* "Về 43space" points at the home page's service band (Task A spec 2.2, marketing-landing home V9-19 spec 5.1). */}
        <nav aria-label={t("information")}>
          <h2 className="mb-2 text-meta font-semibold text-ink">{t("information")}</h2>
          <ul>
            <li>
              <Link
                href="/#home-service"
                className={`inline-flex min-h-8 items-center text-footer underline-offset-2 hover:text-ink hover:underline tablet:text-meta ${FOCUS}`}
              >
                {t("about")}
              </Link>
            </li>
          </ul>
        </nav>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1.5 border-t border-line pt-3 text-fine">
        <p>{t("legal", { name: siteConfig.legalName })}</p>
        <a href={siteConfig.links.contact} className={`inline-flex min-h-6 items-center underline-offset-2 hover:text-ink hover:underline ${FOCUS}`}>
          {t("contact", { email: siteConfig.contactEmail })}
        </a>
      </div>
    </footer>
  );
}
