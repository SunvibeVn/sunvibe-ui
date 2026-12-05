import { Card } from "@/components/ui/card";

import { listingDetailModel } from "../lib/listing-detail-model";
import type { ListingDetailTranslate, PublicListing } from "../types";

/**
 * "Mô tả", "Đặc điểm" and the updated line (listing-detail E07-S1 spec E07S1-D12, BR-2 groups 7 and 9): the description
 * as plain text with its line breaks, nothing turned into a link; the selected features only, in BR-3's order; the date
 * the shown version went live.
 */
export function ListingDescriptionSection({ listing, t }: { listing: PublicListing; t: ListingDetailTranslate }) {
  const model = listingDetailModel(listing, t);
  return (
    <Card as="section" padding="lg">
      <h2 className="text-title font-semibold text-ink">{t("description.heading")}</h2>
      <p className="mt-3 whitespace-pre-line break-words text-body text-ink">{model.description}</p>
      {model.features.length > 0 ? (
        <>
          <h2 className="mt-6 text-title font-semibold text-ink">{t("features.heading")}</h2>
          <ul className="mt-3 grid list-disc gap-x-8 gap-y-2 pl-5 text-body text-ink sm:grid-cols-2">
            {model.features.map((feature) => (
              <li key={feature}>{feature}</li>
            ))}
          </ul>
        </>
      ) : null}
      <p className="mt-6 text-small text-ink-subtle">{model.updatedLine}</p>
    </Card>
  );
}
