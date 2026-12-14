import { Card } from "@/components/ui/card";

import { listingDetailModel } from "../lib/listing-detail-model";
import type { ListingDetailTranslate, PublicListing } from "../types";

/**
 * The first screen of a listing page (listing-detail E07-S1 spec E07S1-D12, E07S1-D1; E07-S3 spec E07S3-D13): the rent
 * with the fee sentence beside it, the title as the page's only h1, the type and place, the KT-3 sentence with its
 * date, the rooms and area, then the mode and the code as plain selectable text. No photo frame, no button.
 */
export function ListingSummarySection({ listing, t }: { listing: PublicListing; t: ListingDetailTranslate }) {
  const model = listingDetailModel(listing, t);
  return (
    <Card as="section" padding="lg">
      <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-heading font-semibold text-ink sm:text-3xl">{model.rentLine}</span>
        <span className="text-small font-medium text-ink-muted">{model.feeSentence}</span>
      </p>
      <h1 className="mt-3 break-words text-title font-semibold text-ink sm:text-heading">{model.title}</h1>
      {model.placeLine ? <p className="mt-2 text-body text-ink-muted">{model.placeLine}</p> : null}
      <p className="mt-1 text-small text-ink-muted">{model.confirmedLine}</p>
      {/* A space in the page's text: the KT-3 sentence ends in a date and a full stop, the rooms line starts with a
          number, and run together they would read as one number ("2026.2"). */}{" "}
      <p className="mt-1 text-body text-ink">{model.roomsLine}</p>
      <p className="mt-4 text-small text-ink-subtle">{model.modeAndCodeLine}</p>
    </Card>
  );
}
