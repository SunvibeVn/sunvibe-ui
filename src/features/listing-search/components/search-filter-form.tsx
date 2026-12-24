"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useActionState, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { SubmitButton } from "@/components/ui/submit-button";

import { rentFieldText } from "../lib/rent-text";
import { submitSearchFilter } from "../lib/search-filter-flow";
import type { AppliedSearch } from "../lib/search-page-flow";
import { MAX_WARDS, appliedHref } from "../lib/search-state";
import { wardText } from "../lib/search-text";
import type { PublicProvince, PublicWard } from "../types";

import { useSearchTarget } from "./search-target-context";
import { useEarlyChoice } from "./use-early-choice";

/**
 * Scrolls the ward box to the first checked ward when that ward is below the box's edge (listing-search E07-S9 spec
 * 3.7, SV-391 item 6). The box's own `scrollTop` only, never `scrollIntoView`, which would move the page too.
 */
function scrollToFirstChecked(box: HTMLUListElement) {
  const row = box.querySelector("input:checked")?.closest("li");
  if (!(row instanceof HTMLElement)) return;
  if (row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = row.offsetTop;
}

/**
 * The filter panel's form (listing-search E07-S8 spec 3.4 item 3, 6.3, 6.4; BR-3, BR-6; E07S8-P14, P18; E07-S9 spec 3.7):
 * "Tỉnh/thành" ("Mọi tỉnh/thành" first, then the catalog's provinces), whose change opens that province's search at
 * once; the ward group "Xã/phường", a checkbox per ward of the applied province "{kind} {name}" in the catalog's order
 * with the hint, ten checked disabling the rest (without a province: the sentence and no checkbox); the price group,
 * "Từ" and "Đến", the applied amounts written "5.000.000"; "Áp dụng". The order in use rides as a hidden field, and
 * `wardsProvince` names the province whose wards the form shows, so another province drops them. Each search is a
 * `router.push`, the typed amounts with it, sent through the page's search target: while a search sent from the page
 * has no answer, the order is that search's (spec 3.7 "Two quick choices"). The form is fully controlled, so React's
 * reset after the action keeps what was chosen while the next page opens. The form stays in place across searches:
 * when the address of the applied values changes, it takes the new province, wards and amounts; when the wait for a
 * search sent from the page ends (its answer shows, or Back drops it), it takes the applied province and amounts, so a
 * dropped province or a left-out amount never stays.
 * A choice made before the page's scripts ran counts once they have run: a province searches at once, wards and amounts
 * stay for "Áp dụng" (E07S9-D7). The ward box opens scrolled to the first checked ward. A browser takes the focus from
 * "Áp dụng" while its search opens (the button is disabled then), so the form gives it back once the search is over,
 * unless the visitor moved on.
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
  const target = useSearchTarget();
  const provinceId = useId();
  const hintId = useId();
  const rentFromId = useId();
  const rentToId = useId();
  const appliedProvince = applied.province?.code ?? "";
  const address = appliedHref(applied, { page: applied.page });
  const [shownAddress, setShownAddress] = useState(address);
  const [shownWaiting, setShownWaiting] = useState(target.waiting);
  const [province, setProvince] = useState(appliedProvince);
  const [checked, setChecked] = useState<string[]>(() => applied.wards.map((ward) => ward.code));
  const [rentFrom, setRentFrom] = useState(() => rentFieldText(applied.rentFrom));
  const [rentTo, setRentTo] = useState(() => rentFieldText(applied.rentTo));
  if (shownAddress !== address || shownWaiting !== target.waiting) {
    setShownAddress(address);
    setShownWaiting(target.waiting);
    // The wards with a new applied address only: one ticked during a wait has not been sent, and stays.
    if (shownAddress !== address) setChecked(applied.wards.map((ward) => ward.code));
    // The rest at the end of the wait for a search sent from the page, too.
    if (shownAddress !== address || !target.waiting) {
      setProvince(appliedProvince);
      setRentFrom(rentFieldText(applied.rentFrom));
      setRentTo(rentFieldText(applied.rentTo));
    }
  }
  const [, formAction, pending] = useActionState(
    (_state: null, formData: FormData) =>
      submitSearchFilter(formData, {
        navigate: (href) => target.send(href, (next) => router.push(next)),
        sent: target.lastSent(),
      }),
    null,
  );
  const form = useEarlyChoice({ province, ward: checked, rentFrom, rentTo }, (chosen, element) => {
    // The wards "Áp dụng" would send; without the scripts nothing stopped an eleventh.
    setChecked(chosen.ward.slice(0, MAX_WARDS));
    setRentFrom(chosen.rentFrom);
    setRentTo(chosen.rentTo);
    if (chosen.province === province) return;
    setProvince(chosen.province);
    // After the commit: the page's provider is hydrated in the same one, and forgets a search sent before its own effect.
    queueMicrotask(() => element.requestSubmit());
  });
  const full = checked.length >= MAX_WARDS;

  /**
   * The button that held the focus when the search was sent, until the search is over. A layout effect, in the commit that
   * enables the button: a later one could take the button of the next press.
   */
  const sentFrom = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    if (pending) return;
    const button = sentFrom.current;
    sentFrom.current = null;
    if (button && (document.activeElement === null || document.activeElement === document.body)) button.focus();
  }, [pending]);

  /** The ward box, scrolled to its first checked ward for each applied address and when a closed panel opens. */
  const wardBox = useRef<HTMLUListElement | null>(null);
  useEffect(() => {
    const box = wardBox.current;
    if (!box) return;
    const scroll = () => scrollToFirstChecked(box);
    scroll();
    const panel = box.closest("details");
    panel?.addEventListener("toggle", scroll);
    return () => panel?.removeEventListener("toggle", scroll);
  }, [address]);

  return (
    <form
      ref={form}
      autoComplete="off"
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
            // A choice that hydrated the form has been carried out already.
            if (event.target.value === province) return;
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
            <ul ref={wardBox} className="relative mt-2 max-h-72 overflow-y-auto rounded-control border border-line px-3 py-1">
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
                          // Without the ward first: a press that hydrated the form has been counted already.
                          setChecked((current) => {
                            const others = current.filter((code) => code !== ward.code);
                            return on ? [...others, ward.code] : others;
                          });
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
      <fieldset className="min-w-0">
        <legend className="text-small font-semibold text-ink">{s("search.rent")}</legend>
        <div className="mt-2 grid grid-cols-2 gap-3">
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor={rentFromId} className="text-meta text-ink-muted">
              {s("search.rentFrom")}
            </label>
            <Input
              id={rentFromId}
              name="rentFrom"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={rentFrom}
              onChange={(event) => setRentFrom(event.target.value)}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor={rentToId} className="text-meta text-ink-muted">
              {s("search.rentTo")}
            </label>
            <Input
              id={rentToId}
              name="rentTo"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={rentTo}
              onChange={(event) => setRentTo(event.target.value)}
            />
          </div>
        </div>
      </fieldset>
      <SubmitButton variant="secondary">{s("search.apply")}</SubmitButton>
    </form>
  );
}
