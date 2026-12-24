import Link from "next/link";
import type { ReactElement } from "react";

import { AreaIcon, BathIcon, BedIcon, CheckInCircleIcon } from "@/components/icons";
import { Card } from "@/components/ui/card";
import type { ListingDetailTranslate } from "@/features/listing-detail";

import { type ListingCardModel, listingCardModel } from "../lib/listing-card-model";
import type { ListingSearchTranslate, PlaceCatalog, PublicListingCard } from "../types";

/** The figures' icons, as the prototype draws them. */
const FIGURE_ICONS: Record<ListingCardModel["figures"][number]["icon"], typeof AreaIcon> = {
  area: AreaIcon,
  bed: BedIcon,
  bath: BathIcon,
};

/** The focus outline of the card's links, the design system's. */
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/**
 * A figure of the strip; from the second on, a 3 px dot at its left edge. From 901 to 1050 px and up to 350 px the strip
 * is narrower, as the prototype's (its `.listing-detail-item`).
 */
const FIGURE =
  "relative flex min-w-0 flex-none items-center gap-1 px-2 py-2 leading-[1.4] whitespace-nowrap compact:max-wide:gap-[3px] compact:max-wide:px-1 max-[21.875rem]:gap-[3px] max-[21.875rem]:px-1 not-first:before:pointer-events-none not-first:before:absolute not-first:before:top-1/2 not-first:before:left-0 not-first:before:size-[3px] not-first:before:-translate-x-1/2 not-first:before:-translate-y-1/2 not-first:before:rounded-full not-first:before:bg-line-strong not-first:before:content-['']";

/**
 * One card of the home block and the search page (listing-search E07-S9 spec 3.8, 6.3, 6.4 P25 to P37; US-7, BR-7;
 * E07S9-D12, D13): the prototype's card, an `article` with the card shadow and square corners. In order: the image
 * block ("Chưa có ảnh"), the pin and the place in capitals with the code at the right, the title on one line in a
 * heading of the level the page gives, the figures with their icons, the living conditions each after the green tick,
 * the rent and "Xem chi tiết". The image, the title and "Xem chi tiết" are three links to the canonical address, none
 * prefetched. No fee, date or type; the tick is the only green, and it never marks a listing as verified (BR-9).
 */
export function ListingResultCard({
  card,
  catalog,
  headingLevel,
  s,
  t,
}: {
  card: PublicListingCard;
  catalog: PlaceCatalog;
  headingLevel: 2 | 3;
  s: ListingSearchTranslate;
  t: ListingDetailTranslate;
}): ReactElement {
  const model = listingCardModel(card, catalog, s, t);
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const open = s("card.open", { title: model.title });
  return (
    <Card as="article" padding="none" radius="tile" shadow="card" fill className="flex min-w-0 flex-col pb-1.5">
      <Link href={model.href} prefetch={false} aria-label={open} className="block focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-focus">
        <div className="flex aspect-video items-center justify-center bg-surface-muted">
          <p className="text-meta text-ink-muted">{s("card.noPhoto")}</p>
        </div>
      </Link>
      <div className="flex min-w-0 items-center justify-between gap-2 pt-2 text-fine leading-[1.4] text-ink-muted">
        {model.place ? (
          <div className="flex min-w-0 items-center pl-2">
            <span className="inline-flex min-w-0 items-center gap-1">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                className="size-3.5 flex-none"
              >
                <path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0Z" />
                <circle cx="12" cy="10" r="2.3" />
              </svg>
              <span className="min-w-0 tracking-[0.045em] break-words uppercase">{model.place}</span>
            </span>
          </div>
        ) : null}
        <div className="ml-auto flex flex-none items-center px-2 py-[3px]">
          <span aria-label={s("card.code", { code: model.code })} className="tracking-[0.015em] whitespace-nowrap tabular-nums">
            {model.code}
          </span>
        </div>
      </div>
      <Heading className="flex min-w-0 items-baseline px-2 py-1.5">
        <Link
          href={model.href}
          prefetch={false}
          title={model.title}
          className={`min-w-0 flex-1 truncate font-serif text-card-title font-normal tracking-[-0.02em] text-ink ${FOCUS}`}
        >
          {model.title}
        </Link>
      </Heading>
      {model.figures.length > 0 ? (
        <ul
          aria-label={s("card.figures")}
          className="flex w-fit max-w-full flex-nowrap items-stretch self-start overflow-hidden bg-surface-muted text-fine text-ink compact:max-wide:text-[0.625rem] max-[21.875rem]:text-[0.625rem]"
        >
          {model.figures.map(({ icon, text }) => {
            const FigureIcon = FIGURE_ICONS[icon];
            return (
              <li key={icon} className={FIGURE}>
                <FigureIcon strokeWidth={1.6} className="size-3.5 flex-none compact:max-wide:size-3 max-[21.875rem]:size-3" />
                <span>{text}</span>
              </li>
            );
          })}
        </ul>
      ) : null}
      {model.conditions.length > 0 ? (
        <ul
          aria-label={s("card.conditions")}
          className="mx-1 mt-[5px] flex flex-wrap content-start items-center gap-x-[9px] gap-y-1.5 rounded-[4px] px-[7px] pt-1.5 pb-0.5 text-caption leading-[1.4] text-ink"
        >
          {model.conditions.map((condition) => (
            <li key={condition} className="inline-flex max-w-full min-w-0 items-center gap-[3px]">
              <CheckInCircleIcon strokeWidth={1.7} className="size-[15px] flex-none text-accent" />
              <span className="min-w-0 break-words">{condition}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-auto flex items-center justify-between gap-1.5 px-2.5 pt-[3px]">
        <p className="text-price font-semibold whitespace-nowrap text-ink tabular-nums">
          {model.rent} <span className="text-caption font-normal text-ink-muted">{s("card.rentUnit")}</span>
        </p>
        <Link
          href={model.href}
          prefetch={false}
          aria-label={open}
          className={`inline-flex min-h-10 items-center justify-end gap-[7px] text-caption font-medium whitespace-nowrap text-ink transition-opacity hover:underline hover:underline-offset-[3px] hover:opacity-70 motion-reduce:transition-none after:size-0 after:border-y-[3px] after:border-l-4 after:border-y-transparent after:border-l-current after:content-[''] ${FOCUS}`}
        >
          {s("card.details")}
        </Link>
      </div>
    </Card>
  );
}
