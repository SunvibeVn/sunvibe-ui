import { Card } from "@/components/ui/card";
import type { ListingCompanyContact } from "@/config/public-env";

import type { ListingDetailTranslate } from "../types";

/** The four statements a listing page can make, in the order of spec 6.2 (KT-1 to KT-4). */
const STATEMENTS = ["kt1", "kt2", "kt3", "kt4"] as const;

/** Each statement's four rows: what was checked, who checks, which date the page shows, and what it does not mean. */
const ROWS = [
  ["whatLabel", "what"],
  ["whoLabel", "who"],
  ["dateLabel", "date"],
  ["notMeaningLabel", "notMeaning"],
] as const;

/** The four points 43Space did not check, in the brief's order (BR-4), the same as on a listing page. */
const UNCHECKED = ["ownership", "condition", "availability", "broker"] as const;

const PART_CLASS = "mt-8";
const HEADING_CLASS = "text-title font-semibold text-ink";
const TEXT_CLASS = "mt-3 text-body text-ink";

/**
 * The body of /trust-policy (listing-detail E07-S3 spec E07S3-D15, 6.2, 6.4; BR-13; US-11): the title, then BR-13's
 * parts in order. Part 5 asks the visitor to call when the company channel is set and to follow the warning when it is
 * not; part 7, the channel, shows only when it is set, as plain text (E07S3-D20). Parts 3 and 4 are the listing page's
 * own points and warning. No listing data: the page is the same for every listing.
 */
export function TrustPolicySection({ contact, t }: { contact: ListingCompanyContact | null; t: ListingDetailTranslate }) {
  return (
    <Card padding="lg">
      <h1 className="break-words text-title font-semibold text-ink sm:text-heading">{t("trustPolicy.title")}</h1>
      <section aria-labelledby="trust-policy-broker" className="mt-6">
        <h2 id="trust-policy-broker" className={HEADING_CLASS}>
          {t("trustPolicy.brokerTitle")}
        </h2>
        <p className={TEXT_CLASS}>{t("trustPolicy.broker")}</p>
      </section>
      <section aria-labelledby="trust-policy-checks" className={PART_CLASS}>
        <h2 id="trust-policy-checks" className={HEADING_CLASS}>
          {t("trustPolicy.checksTitle")}
        </h2>
        <p className={TEXT_CLASS}>{t("trustPolicy.checksIntro")}</p>
        {STATEMENTS.map((statement) => (
          <dl key={statement} className="mt-4 space-y-2 border-l-2 border-line pl-4">
            {ROWS.map(([label, value]) => (
              <div key={value}>
                <dt className="text-small font-medium text-ink-muted">{t(`trustPolicy.${label}`)}</dt>
                <dd className="text-body text-ink">{t(`trustPolicy.${statement}.${value}`)}</dd>
              </div>
            ))}
          </dl>
        ))}
      </section>
      <section aria-labelledby="trust-policy-unchecked" className={PART_CLASS}>
        <h2 id="trust-policy-unchecked" className={HEADING_CLASS}>
          {t("trustPolicy.uncheckedTitle")}
        </h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-body text-ink">
          {UNCHECKED.map((point) => (
            <li key={point}>{t(`checks.unchecked.${point}`)}</li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="trust-policy-warning" className={PART_CLASS}>
        <h2 id="trust-policy-warning" className={HEADING_CLASS}>
          {t("trustPolicy.warningTitle")}
        </h2>
        <p className={TEXT_CLASS}>{t("checks.warning")}</p>
      </section>
      <section aria-labelledby="trust-policy-report" className={PART_CLASS}>
        <h2 id="trust-policy-report" className={HEADING_CLASS}>
          {t("trustPolicy.reportTitle")}
        </h2>
        <p className={TEXT_CLASS}>{contact ? t("trustPolicy.reportSet") : t("trustPolicy.reportUnset")}</p>
      </section>
      <section aria-labelledby="trust-policy-handling" className={PART_CLASS}>
        <h2 id="trust-policy-handling" className={HEADING_CLASS}>
          {t("trustPolicy.handlingTitle")}
        </h2>
        <p className={TEXT_CLASS}>{t("trustPolicy.handling")}</p>
      </section>
      {contact ? (
        <section aria-labelledby="trust-policy-channel" className={PART_CLASS}>
          <h2 id="trust-policy-channel" className={HEADING_CLASS}>
            {t("trustPolicy.channelTitle")}
          </h2>
          <p className={TEXT_CLASS}>{t("trustPolicy.channel", { channel: contact.channel, hours: contact.hours })}</p>
        </section>
      ) : null}
      <p className="mt-8 text-small text-ink-muted">{t("trustPolicy.version")}</p>
    </Card>
  );
}
