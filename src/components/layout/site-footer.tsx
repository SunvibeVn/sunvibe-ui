import { Logo } from "@/components/brand/logo";
import { ArrowRightIcon, ArrowUpIcon, MailIcon } from "@/components/icons";
import { buttonClass } from "@/components/ui/button";
import { footerNav } from "@/config/navigation";
import { siteConfig } from "@/config/site";
import { BackToTop } from "./back-to-top";

const footerTags = ["AI Matchmaking", "Agentic Workflows", "24/7 Assistant"];

/** The focus outline of a link on the brand surface. */
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-inverse";

export function SiteFooter() {
  return (
    <footer className="bg-brand text-ink-inverse-muted">
      <div className="mx-auto max-w-page px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-12 py-14 sm:py-16 lg:grid-cols-12 lg:gap-8">
          <div className="lg:col-span-5">
            <Logo tone="brand" />
            <p className="mt-5 max-w-sm text-small leading-relaxed text-ink-inverse-muted">
              Sunvibe is an AI-native platform for leasing apartments, houses,
              and offices, combining real estate expertise with intelligent
              automation to make renting seamless for landlords and tenants.
            </p>
            <div className="mt-6 flex flex-wrap gap-2">
              {footerTags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-pill border border-line-inverse px-3 py-1 text-caption font-medium text-ink-inverse-muted"
                >
                  {tag}
                </span>
              ))}
            </div>
            <a href={siteConfig.links.waitlist} className={`${buttonClass({ variant: "inverse" })} mt-8`}>
              Request Early Access
              <ArrowRightIcon size={18} />
            </a>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 lg:col-span-7">
            {footerNav.map((group) => (
              <div key={group.title}>
                <h3 className="text-small font-semibold text-ink-inverse">
                  {group.title}
                </h3>
                <ul className="mt-4 space-y-3">
                  {group.links.map((link) => (
                    <li key={link.label}>
                      <a
                        href={link.href}
                        className={`text-small text-ink-inverse-muted transition-colors motion-reduce:transition-none hover:text-ink-inverse hover:underline ${FOCUS}`}
                      >
                        {link.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-col items-center justify-between gap-4 border-t border-line-inverse py-6 text-small text-ink-inverse-muted md:flex-row">
          <p>© 2026 {siteConfig.legalName}</p>
          <div className="flex flex-col items-center gap-4 sm:flex-row sm:gap-6">
            <a
              href={siteConfig.links.contact}
              className={`inline-flex items-center gap-2 font-medium text-ink-inverse-muted transition-colors motion-reduce:transition-none hover:text-ink-inverse hover:underline ${FOCUS}`}
            >
              <MailIcon size={16} />
              Contact us: {siteConfig.contactEmail}
            </a>
            <BackToTop className={buttonClass({ variant: "inverse" })}>
              Back to top
              <ArrowUpIcon size={14} />
            </BackToTop>
          </div>
        </div>
      </div>
    </footer>
  );
}
