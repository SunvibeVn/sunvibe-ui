import { ArrowRightIcon } from "@/components/icons";
import { buttonClass } from "@/components/ui/button";
import { siteConfig } from "@/config/site";
import { heroStats } from "../data/content";
import { ProductPreview } from "./product-preview";

/** Today's larger size of the hero links, over buttonClass's default (design-system-foundation spec 4.6 "Caller classes"). */
const LINK_SIZE = "w-full px-7! py-3.5! text-base! sm:w-auto";

export function HeroSection() {
  return (
    <section className="relative overflow-hidden">
      <div className="mx-auto grid max-w-page grid-cols-1 items-center gap-16 px-4 pb-20 pt-16 sm:px-6 sm:pt-24 lg:grid-cols-2 lg:gap-12 lg:px-8 lg:pb-28 lg:pt-28">
        <div className="text-center lg:text-left">
          <span className="inline-flex items-center gap-2 rounded-pill bg-surface-muted px-3.5 py-1.5 text-caption font-medium text-ink sm:text-small">
            <span className="h-1.5 w-1.5 rounded-pill bg-primary" />
            AI-native property rental platform
          </span>

          <h2 className="mt-6 text-4xl font-semibold leading-[1.1] tracking-tight text-ink sm:text-5xl lg:text-6xl">
            Effortless property rentals,{" "}
            <span className="text-ink">
              powered by intelligent automation.
            </span>
          </h2>

          <p className="mx-auto mt-6 max-w-xl text-body leading-relaxed text-ink-muted sm:text-lg lg:mx-0">
            The next-generation platform for leasing apartments, houses, and
            offices. We blend real estate expertise with advanced AI to make
            renting seamless for everyone.
          </p>

          <div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row lg:justify-start">
            <a href={siteConfig.links.waitlist} className={`${buttonClass({ variant: "primary" })} ${LINK_SIZE}`}>
              Request Early Access
              <ArrowRightIcon size={18} />
            </a>
            <a href="#features" className={`${buttonClass({ variant: "secondary" })} ${LINK_SIZE}`}>
              Explore features
            </a>
          </div>

          <dl className="mx-auto mt-12 grid max-w-md grid-cols-3 gap-6 border-t border-line pt-8 lg:mx-0">
            {heroStats.map((stat) => (
              <div key={stat.label}>
                <dt className="sr-only">{stat.label}</dt>
                <dd className="text-2xl font-semibold text-ink">
                  {stat.value}
                </dd>
                <dd className="mt-1 text-caption text-ink-muted sm:text-small">
                  {stat.label}
                </dd>
              </div>
            ))}
          </dl>
        </div>

        <ProductPreview />
      </div>
    </section>
  );
}
