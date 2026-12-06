import { Card } from "@/components/ui/card";
import type { ListingDetailTranslate } from "@/features/listing-detail";

import { listingCardModel } from "../lib/listing-card-model";
import type { ListingSearchTranslate, PublicListingCard } from "../types";

/**
 * One card of the home list (listing-search E07-S13 spec section 5, BR-7, E07S13-D18): the whole card is one link to the
 * listing page; in order the "Chưa có ảnh" block, the rent with the fee sentence beside it, the title cut after two
 * lines, the type and place, the rooms and area, and the confirmation line when its date reads. Each text is the whole
 * text of its own element. No success colour or icon (design-system BR-9), nothing that moves on hover.
 */
export function ListingResultCard({
  card,
  t,
  s,
}: {
  card: PublicListingCard;
  t: ListingDetailTranslate;
  s: ListingSearchTranslate;
}) {
  const model = listingCardModel(card, t, s);
  return (
    <Card href={model.href} padding="none">
      <div className="flex aspect-video items-center justify-center rounded-t-card border-b border-line bg-surface-muted">
        <p className="text-small text-ink-muted">{s("card.noPhoto")}</p>
      </div>
      <div className="p-4">
        <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="text-title font-semibold text-ink">{model.rent}</span>
          <span className="text-small text-ink-muted">{model.feeSentence}</span>
        </p>
        <p className="mt-2 line-clamp-2 break-words text-body font-medium text-ink">{model.title}</p>
        {model.typeAndPlace ? <p className="mt-2 text-small text-ink-muted">{model.typeAndPlace}</p> : null}
        <p className="mt-1 text-small text-ink-muted">{model.roomsAndArea}</p>
        {model.confirmedOrNull ? <p className="mt-3 text-caption text-ink-subtle">{model.confirmedOrNull}</p> : null}
      </div>
    </Card>
  );
}
