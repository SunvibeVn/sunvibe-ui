"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useActionState, useEffect, useId, useRef, useState } from "react";

import { Select } from "@/components/ui/select";
import { SubmitButton } from "@/components/ui/submit-button";

import { submitSearchFilter } from "../lib/search-filter-flow";
import type { AppliedSearch } from "../lib/search-page-flow";
import { MAX_WARDS, appliedHref } from "../lib/search-state";
import { wardText } from "../lib/search-text";
import type { PublicProvince, PublicWard } from "../types";

/**
 * The filter panel's form (listing-search E07-S8 spec 3.4 item 3, 6.3, 6.4; BR-3, BR-6; E07S8-P14, P18): "Tỉnh/thành"
 * ("Mọi tỉnh/thành" first, then the catalog's provinces), whose change opens that province's search at once; the ward
 * group "Xã/phường", a checkbox per ward of the applied province "{kind} {name}" in the catalog's order with the hint,
 * ten checked disabling the rest (without a province: the sentence and no checkbox); "Áp dụng". The order in use rides
 * as a hidden field, and `wardsProvince` names the province whose wards the form shows, so another province drops
 * them. Each search is a `router.push`. The form is fully controlled, so React's reset after the action keeps what was
 * chosen while the next page opens. The form stays in place across searches: when the address of the applied values
 * changes, it takes the new province and wards. A browser takes the focus from "Áp dụng" while its search opens (the
 * button is disabled then), so the form gives it back once the search is over, unless the visitor moved on.
 */
export function SearchFilterForm({
  provinces,
  provinceWards,
  applied,
}: {
  provinces: PublicProvince[];
  provinceWards: PublicWard[];
  applied: AppliedSearch;
}) {
  const s = useTranslations("ListingSearch");
  const t = useTranslations("ListingDetail");
  const router = useRouter();
  const provinceId = useId();
  const hintId = useId();
  const appliedProvince = applied.province?.code ?? "";
  const address = appliedHref(applied, { page: applied.page });
  const [shownAddress, setShownAddress] = useState(address);
  const [province, setProvince] = useState(appliedProvince);
  const [checked, setChecked] = useState<string[]>(() => applied.wards.map((ward) => ward.code));
  if (shownAddress !== address) {
    setShownAddress(address);
    setProvince(appliedProvince);
    setChecked(applied.wards.map((ward) => ward.code));
  }
  const [, formAction, pending] = useActionState(
    (_state: null, formData: FormData) => submitSearchFilter(formData, { navigate: (href) => router.push(href) }),
    null,
  );
  const full = checked.length >= MAX_WARDS;

  /** The button that held the focus when the search was sent, until the search is over. */
  const sentFrom = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (pending) return;
    const button = sentFrom.current;
    sentFrom.current = null;
    if (button && (document.activeElement === null || document.activeElement === document.body)) button.focus();
  }, [pending]);

  return (
    <form
      action={formAction}
      onSubmit={(event) => {
        const focused = document.activeElement;
        sentFrom.current = focused instanceof HTMLButtonElement && event.currentTarget.contains(focused) ? focused : null;
      }}
      onReset={(event) => event.preventDefault()}
      className="flex flex-col gap-4"
    >
      <input type="hidden" name="wardsProvince" value={appliedProvince} />
      <input type="hidden" name="sort" value={applied.order === "latest" ? "" : applied.order} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor={provinceId} className="text-small font-semibold text-ink">
          {s("search.province")}
        </label>
        <Select
          id={provinceId}
          name="province"
          value={province}
          onChange={(event) => {
            setProvince(event.target.value);
            event.currentTarget.form?.requestSubmit();
          }}
        >
          <option value="">{s("search.provinceAll")}</option>
          {provinces.map((item) => (
            <option key={item.code} value={item.code}>
              {item.name}
            </option>
          ))}
        </Select>
      </div>
      <fieldset className="min-w-0" aria-describedby={appliedProvince ? hintId : undefined}>
        <legend className="text-small font-semibold text-ink">{s("search.wards")}</legend>
        {appliedProvince ? (
          <>
            <p id={hintId} className="mt-1 text-meta text-ink-muted">
              {s("search.wardsHint")}
            </p>
            <ul className="mt-2 max-h-72 overflow-y-auto rounded-control border border-line px-3 py-1">
              {provinceWards.map((ward) => {
                const isChecked = checked.includes(ward.code);
                return (
                  <li key={ward.code}>
                    <label className="flex min-h-11 min-w-0 cursor-pointer items-center gap-2 py-1 text-small text-ink break-words has-disabled:cursor-not-allowed has-disabled:text-disabled-ink">
                      <input
                        type="checkbox"
                        name="ward"
                        value={ward.code}
                        checked={isChecked}
                        disabled={full && !isChecked}
                        onChange={(event) => {
                          const on = event.target.checked;
                          setChecked((current) => (on ? [...current, ward.code] : current.filter((code) => code !== ward.code)));
                        }}
                        className="size-4 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                      />
                      <span className="min-w-0">{wardText(ward, t)}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <p className="mt-1 text-meta text-ink-muted">{s("search.wardsNeedProvince")}</p>
        )}
      </fieldset>
      <SubmitButton variant="secondary">{s("search.apply")}</SubmitButton>
    </form>
  );
}
