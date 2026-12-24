import { formatDate } from "@/lib/format/vietnam-time";

import type { ListingDetailTranslate, PublicListing } from "../types";

import {
  areaText,
  depositText,
  feeRowText,
  feeSentenceText,
  minimumTermText,
  noFeeText,
  paymentPeriodText,
  rentText,
  roomsText,
} from "./listing-terms-text";

/** What the sections of a listing page show (listing-detail E07-S1 spec E07S1-D12; E07-S3 spec E07S3-D13). */
export type ListingDetailModel = {
  rentLine: string;
  feeSentence: string;
  title: string;
  /** "{type} · {kind} {ward}, {province}", each part only when the answer has it; null when it has none. */
  placeLine: string | null;
  roomsLine: string;
  modeAndCodeLine: string;
  terms: {
    rent: string;
    deposit: string;
    minimumTerm: string;
    paymentPeriod: string;
    /** One row per fee, in the answer's order; null when the listing asks none. */
    fees: string[] | null;
    feesEmpty: string;
  };
  description: string;
  features: string[];
  updatedLine: string;
  code: string;
  /** KT-3: the owner confirmed the unit is free to a 43Space staff member, on `lastConfirmedOn` as dd/MM/yyyy. */
  confirmedLine: string;
  /** KT-1: the visit with a reviewed survey, on `surveyVisitedOn` as dd/MM/yyyy; null when no source holds. */
  surveyedLineOrNull: string | null;
  /** KT-2: the signed agreement checked by a manager; every shown listing has it, so it has no date. */
  agreementLine: string;
};

/** The parts of one line, between middle dots. */
const SEPARATOR = " · ";

/** The place: "Phường Hải Châu, Đà Nẵng", or the part the answer has; null without either. */
export function placeText(
  t: ListingDetailTranslate,
  listing: Pick<PublicListing, "provinceName" | "wardName" | "wardType">,
): string | null {
  const ward =
    listing.wardType && listing.wardName
      ? t("ward", { kind: t(`wardTypes.${listing.wardType}`), name: listing.wardName })
      : null;
  const province = listing.provinceName;
  if (ward && province) return t("place", { ward, province });
  return ward ?? province ?? null;
}

/** The selected features, in listing-publish BR-3's order; a false or null one is left out. */
function featuresText(t: ListingDetailTranslate, features: PublicListing["features"]): string[] {
  const shown: Array<string | null> = [
    features.furnishing ? t(`features.furnishing.${features.furnishing}`) : null,
    features.airConditioner ? t("features.airConditioner") : null,
    features.waterHeater ? t("features.waterHeater") : null,
    features.fridge ? t("features.fridge") : null,
    features.washingMachine ? t(`features.washingMachine.${features.washingMachine}`) : null,
    features.kitchen ? t(`features.kitchen.${features.kitchen}`) : null,
    features.balcony ? t("features.balcony") : null,
    features.elevator ? t("features.elevator") : null,
    features.motorbikeParking ? t("features.motorbikeParking") : null,
    features.carParking ? t("features.carParking") : null,
    features.internet ? t("features.internet") : null,
    features.pets ? t(`features.pets.${features.pets}`) : null,
    features.noSharedLandlord ? t("features.noSharedLandlord") : null,
    features.flexibleHours ? t("features.flexibleHours") : null,
  ];
  return shown.filter((text): text is string => text !== null);
}

/**
 * The answer as the page shows it: groups 1 to 9 of BR-2, no photo. The updated line is the date the shown version went
 * live; `lastConfirmedOn` shows only in the KT-3 line. Every date is dd/MM/yyyy: no ISO date reaches the page
 * (E07S3-D21).
 */
export function listingDetailModel(listing: PublicListing, t: ListingDetailTranslate): ListingDetailModel {
  const { terms } = listing;
  const type = listing.propertyType ? t(`propertyTypes.${listing.propertyType}`) : null;
  const place = placeText(t, listing);
  const placeParts = [type, place].filter((part): part is string => part !== null);
  const rent = rentText(t, terms.monthlyRent);
  const feeSentence = feeSentenceText(t, terms.mandatoryFees);
  return {
    rentLine: rent,
    feeSentence,
    title: listing.title,
    placeLine: placeParts.length > 0 ? placeParts.join(SEPARATOR) : null,
    roomsLine: [
      roomsText(t, "bedrooms", listing.bedrooms),
      roomsText(t, "bathrooms", listing.bathrooms),
      areaText(t, listing.areaSqm),
    ].join(SEPARATOR),
    modeAndCodeLine: [t(`modes.${listing.transactionType}`), t("code", { code: listing.code })].join(SEPARATOR),
    terms: {
      rent,
      deposit: depositText(t, terms.deposit),
      minimumTerm: minimumTermText(t, terms.minimumTermMonths),
      paymentPeriod: paymentPeriodText(t, terms.paymentPeriodMonths),
      fees: terms.mandatoryFees.length > 0 ? terms.mandatoryFees.map((fee) => feeRowText(t, fee)) : null,
      feesEmpty: noFeeText(t),
    },
    description: listing.description,
    features: featuresText(t, listing.features),
    updatedLine: t("updated", { date: formatDate(listing.liveOn) }),
    code: listing.code,
    confirmedLine: t("checks.confirmed", { date: formatDate(listing.lastConfirmedOn) }),
    surveyedLineOrNull: listing.surveyVisitedOn
      ? t("checks.surveyed", { date: formatDate(listing.surveyVisitedOn) })
      : null,
    agreementLine: t("checks.agreement"),
  };
}
