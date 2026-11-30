import Link from "next/link";
import type { ReactNode } from "react";
import { MapPinIcon, SearchIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import {
  propertySearchTypes,
  searchAreas,
  searchPriceMaxOptions,
  searchPriceMinOptions,
} from "../data/content";

/** `prompt` goes under the search card; the page decides whether to show it (e.g. guests only). */
export function SearchHero({ prompt }: { prompt?: ReactNode }) {
  return (
    <section aria-label="Property search" className="rounded-b-2xl bg-brand text-ink-inverse">
      <div className="mx-auto flex max-w-page flex-col px-4 pt-8 pb-8 sm:px-6 sm:pt-11 sm:pb-11 lg:px-8 lg:pt-13 lg:pb-13">
        <h1 className="text-center text-3xl font-bold tracking-tight sm:text-4xl lg:text-5xl">
          This is where we start
        </h1>

        {/* The card's own text-ink keeps its content dark on the brand section; lg: padding over the card's p-4 sm:p-5. */}
        <Card raised className="mt-4 lg:mt-10 lg:px-5 lg:py-4">
          <form role="search" method="get" action="/" className="flex flex-col gap-4 lg:flex-row lg:items-stretch lg:gap-4">
            <fieldset className="min-w-0 lg:flex lg:w-[8.75rem] lg:shrink-0">
              <legend className="sr-only">Property type</legend>
              <div className="flex w-full rounded-control bg-surface-muted p-1 lg:flex-col lg:justify-center lg:gap-1 lg:bg-transparent lg:p-0">
                {propertySearchTypes.map((type, index) => (
                  <label key={type.value} className="flex-1 cursor-pointer">
                    <input
                      type="radio"
                      name="type"
                      value={type.value}
                      defaultChecked={index === 0}
                      className="peer sr-only"
                    />
                    <span className="flex h-10 items-center justify-center rounded-control px-3 text-small font-semibold text-ink-muted transition-colors motion-reduce:transition-none peer-checked:bg-primary peer-checked:text-ink-inverse peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus lg:h-9">
                      {type.label}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            {/* From sm to lg the location has a row of its own, so a long chosen area is not cut at 200% zoom. */}
            <div className="flex min-w-0 flex-1 flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end lg:flex-nowrap lg:gap-3">
              <div className="min-w-0 flex-1 sm:basis-full lg:basis-0">
                <label htmlFor="search-area" className="mb-1.5 block text-small font-medium text-ink">
                  Location
                </label>
                <div className="relative">
                  <MapPinIcon
                    size={18}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-brand"
                  />
                  <Select id="search-area" name="area" defaultValue="" compact className="min-h-11 pl-9">
                    <option value="" disabled>
                      Select area
                    </option>
                    {searchAreas.map((area) => (
                      <option key={area.value} value={area.value}>
                        {area.label}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div className="grid min-w-0 grid-cols-2 gap-3 sm:flex-1 lg:w-[16.5rem] lg:flex-none">
                <div>
                  <label htmlFor="search-price-min" className="mb-1.5 block text-small font-medium text-ink">
                    Price
                  </label>
                  <Select id="search-price-min" name="minPrice" defaultValue="" compact className="min-h-11">
                    <option value="">Min</option>
                    {searchPriceMinOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <label htmlFor="search-price-max" className="mb-1.5 block text-small font-medium text-transparent">
                    Max
                  </label>
                  <Select
                    id="search-price-max"
                    name="maxPrice"
                    defaultValue=""
                    compact
                    className="min-h-11"
                    aria-label="Maximum price"
                  >
                    <option value="">Max</option>
                    {searchPriceMaxOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <Button type="submit" className="h-11 w-full px-8! sm:w-11 sm:shrink-0 sm:px-0!">
                <SearchIcon size={18} />
                <span className="sm:sr-only">Search</span>
              </Button>
            </div>
          </form>
        </Card>

        {prompt}
      </div>
    </section>
  );
}

/** "Find the right home faster: sign up or log in", meant for visitors who are not signed in. */
export function SignUpPrompt() {
  const link =
    "underline underline-offset-2 hover:text-ink-inverse-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-inverse";
  return (
    <p className="mt-5 text-center text-small font-medium text-ink-inverse sm:text-body">
      Find the right home faster:{" "}
      <Link href="/sign-up" className={link}>
        sign up
      </Link>{" "}
      or{" "}
      <Link href="/login" className={link}>
        log in
      </Link>
    </p>
  );
}
