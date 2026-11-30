import { Card } from "@/components/ui/card";
import { features } from "../data/content";

// The page's top scroll padding keeps "/#features" clear of the sticky header (globals.css), so no scroll margin here.
export function FeaturesSection() {
  return (
    <section id="features" className="border-t border-line bg-surface-muted py-20 sm:py-28">
      <div className="mx-auto max-w-page px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-small font-semibold uppercase tracking-widest text-brand">
            AI at the core
          </p>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
            Renting, reimagined with intelligent automation
          </h2>
          <p className="mt-4 text-body leading-relaxed text-ink-muted sm:text-lg">
            Sunvibe replaces slow, manual leasing with AI that matches,
            automates, and responds, so landlords and tenants can focus on what
            matters.
          </p>
        </div>

        <div className="mt-14 grid grid-cols-1 gap-6 md:grid-cols-3 lg:gap-8">
          {features.map((feature) => (
            // Not links (DSF-D9): no hover state, nothing moves.
            <Card key={feature.title} as="article" padding="lg" className="flex flex-col">
              <div className="flex h-12 w-12 items-center justify-center rounded-card bg-brand-tint text-brand">
                {feature.icon}
              </div>
              <h3 className="mt-6 text-title font-semibold text-ink">
                {feature.title}
              </h3>
              <p className="mt-3 text-small leading-relaxed text-ink-muted sm:text-body">
                {feature.description}
              </p>
            </Card>
          ))}
        </div>
      </div>
    </section>
  );
}
