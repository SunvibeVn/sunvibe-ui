import { Card } from "@/components/ui/card";
import type { ListingDetailTranslate } from "@/features/listing-detail";

import { listingCardModel } from "../lib/listing-card-model";
import type { ListingSearchTranslate, PublicListingCard } from "../types";

/**
 * One card of the home list (listing-search E07-S13 spec section 5, BR-7, E07S13-D18; restyled by marketing-landing home
 * V9-19 spec 2.5): the whole card is one link to the listing page, a square tile with the card shadow; in order the
 * "Chưa có ảnh" block, the rent with the fee sentence beside it, the serif title cut after two lines, the type and place
 * on the meta row, the rooms and area on the specs strip, and the confirmation line when its date reads. Each text is the
 * whole text of its own element. No code, chips or "Xem chi tiết"; no success colour or icon (BR-9); nothing moves on
 * hover.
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
    <Card href={model.href} padding="none" radius="tile" shadow="card" fill>
      <div className="flex h-full flex-col">
        <div className="flex aspect-video items-center justify-center bg-surface-muted">
          <p className="text-meta text-ink-muted">{s("card.noPhoto")}</p>
        </div>
        <div className="flex flex-1 flex-col px-2.5 pt-2 pb-2.5">
          <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-price font-semibold tabular-nums text-ink">{model.rent}</span>
            <span className="text-meta text-ink-muted">{model.feeSentence}</span>
          </p>
          <p className="mt-1 line-clamp-2 font-serif text-card-title font-normal tracking-[-0.02em] break-words text-ink">
            {model.title}
          </p>
          {model.typeAndPlace ? (
            <p className="mt-1.5 flex items-start gap-1 text-fine leading-[1.4] tracking-[0.045em] text-ink-muted uppercase">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                className="mt-px size-3.5 shrink-0"
              >
                <path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0Z" />
                <circle cx="12" cy="10" r="2.3" />
              </svg>
              <span className="min-w-0">{model.typeAndPlace}</span>
            </p>
          ) : null}
          <p className="mt-2 w-fit max-w-full bg-surface-muted px-2 py-2 text-fine leading-[1.4] text-ink">{model.roomsAndArea}</p>
          {model.confirmedOrNull ? <p className="mt-auto pt-2 text-meta text-ink-muted">{model.confirmedOrNull}</p> : null}
        </div>
      </div>
    </Card>
  );
}
