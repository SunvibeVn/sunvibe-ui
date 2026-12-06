import type { ListingDetailTranslate, PublicListing } from "../types";

import { placeText } from "./listing-detail-model";
import { listingPath } from "./listing-path-state";
import { areaText, hasOtherMandatoryFees, rentText, roomsText } from "./listing-terms-text";

/** The head of a listing page (listing-detail E07-S1 spec E07S1-D13, BR-8). */
export type ListingMetadataModel = {
  /** The listing's title alone: the site's template adds "| Sunvibe", and no price goes in it. */
  title: string;
  /** BR-8's sentence from the structured fields; a part without a value is left out. */
  description: string;
  canonicalPath: string;
};

export function listingMetadata(listing: PublicListing, t: ListingDetailTranslate): ListingMetadataModel {
  const place = placeText(t, listing);
  const parts = [
    listing.propertyType ? t(`propertyTypes.${listing.propertyType}`) : null,
    roomsText(t, "bedrooms", listing.bedrooms),
    areaText(t, listing.areaSqm),
    place ? t("meta.modeAt", { place }) : t("meta.mode"),
  ].filter((part): part is string => part !== null);
  const price = t("meta.price", {
    rent: rentText(t, listing.terms.monthlyRent),
    fees: hasOtherMandatoryFees(listing.terms.mandatoryFees) ? t("meta.feesSome") : t("meta.feesNone"),
  });
  return {
    title: listing.title,
    description: `${parts.join(", ")}. ${price}`,
    canonicalPath: listingPath(listing),
  };
}
