import type { ReactNode } from "react";

import { Card } from "@/components/ui/card";

import { listingDetailModel } from "../lib/listing-detail-model";
import type { ListingDetailTranslate, PublicListing } from "../types";

/**
 * "Điều kiện thuê" (listing-detail E07-S1 spec E07S1-D12, BR-3): the rent with the fee sentence again, the deposit, the
 * minimum term, the payment period and each mandatory fee in the answer's order with its name as held. Every figure is
 * a value of the answer: no total, no converted deposit, no brokerage fee.
 */
export function ListingTermsSection({ listing, t }: { listing: PublicListing; t: ListingDetailTranslate }) {
  const { terms, feeSentence } = listingDetailModel(listing, t);
  const rows: Array<{ label: string; value: ReactNode }> = [
    {
      label: t("terms.rent"),
      value: (
        <>
          <span className="font-medium">{terms.rent}</span> <span className="text-ink-muted">{feeSentence}</span>
        </>
      ),
    },
    { label: t("terms.deposit"), value: terms.deposit },
    { label: t("terms.minimumTerm"), value: terms.minimumTerm },
    { label: t("terms.paymentPeriod"), value: terms.paymentPeriod },
    {
      label: t("terms.fees"),
      value: terms.fees ? (
        <ul className="list-disc space-y-1 pl-5">
          {terms.fees.map((row, index) => (
            <li key={`${index}-${row}`}>{row}</li>
          ))}
        </ul>
      ) : (
        terms.feesEmpty
      ),
    },
  ];
  return (
    <Card as="section" padding="lg">
      <h2 className="text-title font-semibold text-ink">{t("terms.heading")}</h2>
      <dl className="mt-2 divide-y divide-line">
        {rows.map((row) => (
          <div key={row.label} className="grid gap-1 py-3 sm:grid-cols-[14rem_1fr] sm:gap-4">
            <dt className="text-small text-ink-muted">{row.label}</dt>
            <dd className="break-words text-body text-ink">{row.value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
