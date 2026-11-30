import { ArrowRightIcon } from "@/components/icons";
import { buttonClass } from "@/components/ui/button";
import { siteConfig } from "@/config/site";

export function CtaSection() {
  return (
    <section className="px-4 pb-20 sm:px-6 sm:pb-28 lg:px-8">
      <div className="relative mx-auto max-w-page overflow-hidden rounded-card bg-brand px-6 py-14 text-center sm:px-12 sm:py-20">
        <div className="relative">
          <h2 className="mx-auto max-w-2xl text-3xl font-semibold tracking-tight text-ink-inverse sm:text-4xl">
            Be among the first to rent smarter with Sunvibe
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-body leading-relaxed text-ink-inverse-muted sm:text-lg">
            Join our early access program and help shape the future of
            AI-powered property leasing.
          </p>
          {/* The inverse button on the brand box, at today's larger size. */}
          <a
            href={siteConfig.links.waitlist}
            className={`${buttonClass({ variant: "inverse" })} mt-8 px-7! py-3.5! text-base!`}
          >
            Join the Waitlist
            <ArrowRightIcon size={18} />
          </a>
        </div>
      </div>
    </section>
  );
}
