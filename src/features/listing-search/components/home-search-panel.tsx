import { connection } from "next/server";

import { publicEnv } from "@/config/public-env";

import { readProvinceWards, readProvinces } from "../services/place-catalog-api";

import { HomeSearchForm } from "./home-search-form";

/**
 * The home place form's server part (listing-search E07-S8 spec 3.6; US-10 AC-4, BR-12, E-25, E-26; E07S8-D14): nothing
 * and no read while the switch is off. Otherwise it waits for the request (the prerendered shell keeps the section's
 * reserved box, and the page never waits for it), reads the province list, and shows nothing when that fails or is
 * empty. With one province, that province comes chosen with its wards read here (nothing when they fail or are none);
 * with several, the form comes without a choice and reads a chosen province's wards in the browser.
 */
export async function HomeSearchPanel() {
  if (!publicEnv.listingPublicReadEnabled) return null;
  await connection();
  const provinces = await readProvinces();
  if (provinces.kind !== "ok" || provinces.items.length === 0) return null;
  if (provinces.items.length > 1) return <HomeSearchForm provinces={provinces.items} chosen={null} />;
  const [only] = provinces.items;
  const wards = await readProvinceWards(only.code);
  if (wards.kind !== "ok" || wards.items.length === 0) return null;
  return <HomeSearchForm provinces={provinces.items} chosen={{ province: only.code, wards: wards.items }} />;
}
