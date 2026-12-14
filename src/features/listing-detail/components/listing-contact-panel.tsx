import Link from "next/link";

import { buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { ListingCompanyContact } from "@/config/public-env";

import type { ListingDetailTranslate } from "../types";

/** The page that says what 43Space checks (E07S3-D15). */
const TRUST_POLICY_PATH = "/trust-policy";

/**
 * Group 10 of a listing page (listing-detail E07-S3 spec E07S3-D13, D20, 6.2; BR-5; US-4): with the company's channel
 * and hours set, the sentence naming them and the listing's code, the channel as plain text; with a number to dial too,
 * the "Gọi 43Space" link to it, styled as a button; and always the link to the trust policy page. No button, form or
 * other control: nothing asks to rent, be called back or book a viewing.
 */
export function ListingContactPanel({
  code,
  contact,
  t,
}: {
  code: string;
  contact: ListingCompanyContact | null;
  t: ListingDetailTranslate;
}) {
  return (
    <Card padding="md">
      {contact ? (
        <p className="text-body text-ink">
          {t("contact.line", { channel: contact.channel, hours: contact.hours, code })}
        </p>
      ) : null}
      {contact?.telOrNull ? (
        <div className="mt-3">
          <a href={`tel:${contact.telOrNull}`} className={buttonClass()}>
            {t("contact.call")}
          </a>
        </div>
      ) : null}
      <p className={contact ? "mt-3 text-small" : "text-small"}>
        <Link
          href={TRUST_POLICY_PATH}
          className="inline-flex min-h-6 items-center font-medium text-link underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          {t("contact.trustLink")}
        </Link>
      </p>
    </Card>
  );
}
