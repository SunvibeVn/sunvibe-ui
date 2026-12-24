"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useId } from "react";
import { useFormStatus } from "react-dom";

import { ChevronDownIcon, MapPinIcon, SearchIcon, TagIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";

import type { HomeAreaGroup } from "../lib/home-area-model";
import { HOME_RANGES, type HomeBoxes, type HomeSearch, boxesKey, shownBoxes } from "../lib/home-search-state";

import { useHomeSearch } from "./home-search-context";
import { useEarlyChoice } from "./use-early-choice";

/** The variant of a small phone: at most 350 px wide and at most 650 px high (spec 6.3). */
// The prototype's measures (spec 6.3): 94.5 % of the section, at most 850.5 px; the button under the box up to 900 px and
// in a 198.45 px column from 901 px; gap 10 px, 12 px from 760 px, 8 px on a small phone.
const FORM =
  "mx-auto flex w-[94.5%] max-w-[850.5px] flex-col gap-2.5 tablet:gap-3 compact:flex-row [@media(max-width:350px)_and_(max-height:650px)]:gap-2";

/** The box of the two fields: side by side from 760 px. */
const BOX = "flex min-w-0 flex-col overflow-hidden rounded-control border border-line-strong bg-surface tablet:flex-row compact:flex-1";

/** A field: 52 px high, 54 px from 760 px, 48 px on a small phone; a hover background. */
const FIELD =
  "relative flex min-h-13 min-w-0 items-center transition-colors motion-reduce:transition-none hover:bg-surface-muted tablet:min-h-[54px] tablet:flex-1 [@media(max-width:350px)_and_(max-height:650px)]:min-h-12";

/** The second field's divider: above it, beside it from 760 px. */
const DIVIDER = "border-t border-line-subtle tablet:border-t-0 tablet:border-l";

/**
 * A select over its whole field, without its native arrow, between the icon and the chevron; 16 px text at every width;
 * the design system's focus outline inside the box.
 */
const SELECT =
  "absolute inset-0 h-full w-full min-w-0 cursor-pointer appearance-none truncate bg-transparent pr-10 pl-12 text-body text-ink tablet:pl-[50px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";

const ICON = "pointer-events-none absolute left-[15px] text-ink tablet:left-[17px]";
const CHEVRON = "pointer-events-none absolute right-4 text-ink-muted";

function Field({ id, label, icon, divided, children }: { id: string; label: string; icon: ReactNode; divided: boolean; children: ReactNode }) {
  return (
    <div className={divided ? `${FIELD} ${DIVIDER}` : FIELD}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      {children}
      {icon}
      <ChevronDownIcon size={16} className={CHEVRON} />
    </div>
  );
}

/** "Tìm kiếm": the action button, 52 px, 56 px from 760 px, 48 px on a small phone; disabled while its search waits. */
function SearchButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="action" size="action" fullWidth pending={pending}>
      <SearchIcon size={19} />
      {label}
    </Button>
  );
}

/**
 * The home form (listing-search E07-S9 spec 3.2, 3.3, 6.3; US-10 AC-4, BR-3, BR-12, BR-20; E07S9-D9, D11, D14, P5): one
 * labelled form with "Khu vực" (the pin; the catalog's wards with their kind, one group a province with "Cả {tỉnh/thành}"
 * first when there are two or more), "Khoảng giá" (the tag; the four ranges) and "Tìm kiếm"; no heading, paragraph or
 * link. The boxes show the applied values, or the pending choice made on the applied area and range: a choice changes
 * nothing until "Tìm kiếm", survives a sort and a page change, and is dropped once another area or range is applied
 * ("Xóa bộ lọc", Back). A choice made before the page's scripts ran is such a pending choice too. "Tìm kiếm" searches in
 * place through the page's provider; the form posts to no address and stores nothing.
 */
export function HomeSearchForm({ areas, applied }: { areas: HomeAreaGroup[]; applied: HomeSearch }) {
  const s = useTranslations("ListingSearch");
  const { choice, choose, search } = useHomeSearch();
  const areaId = useId();
  const rangeId = useId();
  const key = boxesKey(applied);
  const boxes = shownBoxes(choice, applied);

  // A choice made on another applied area or range is not shown (shownBoxes), and dropped, so it never comes back.
  useEffect(() => {
    if (choice !== null && choice.madeOn !== key) choose(null);
  }, [choice, choose, key]);

  const pick = (change: Partial<HomeBoxes>) => choose({ ...boxes, ...change, madeOn: key });

  const form = useEarlyChoice(boxes, pick);

  return (
    <form
      ref={form}
      autoComplete="off"
      action={(formData) => search(formData, applied)}
      onReset={(event) => event.preventDefault()}
      aria-label={s("homeForm.label")}
      className={FORM}
    >
      <div className={BOX}>
        <Field id={areaId} label={s("homeForm.area")} icon={<MapPinIcon size={20} className={ICON} />} divided={false}>
          <select id={areaId} name="area" value={boxes.area} onChange={(event) => pick({ area: event.target.value })} className={SELECT}>
            <option value="">{s("homeForm.areaEmpty")}</option>
            {areas.flatMap((group) => {
              const options = group.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ));
              return group.label === null
                ? options
                : [
                    <optgroup key={group.label} label={group.label}>
                      {options}
                    </optgroup>,
                  ];
            })}
          </select>
        </Field>
        <Field id={rangeId} label={s("homeForm.price")} icon={<TagIcon size={20} className={ICON} />} divided>
          <select id={rangeId} name="range" value={boxes.range} onChange={(event) => pick({ range: event.target.value })} className={SELECT}>
            <option value="">{s("homeForm.priceEmpty")}</option>
            {HOME_RANGES.map(({ key: range }) => (
              <option key={range} value={range}>
                {s(`homeForm.${range}`)}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="compact:w-[198.45px] compact:shrink-0">
        <SearchButton label={s("homeForm.submit")} />
      </div>
    </form>
  );
}
