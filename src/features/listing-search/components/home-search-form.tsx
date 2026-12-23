"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type ReactNode, useActionState, useId, useRef, useState } from "react";

import { ChevronDownIcon, MapPinIcon, SearchIcon } from "@/components/icons";
import { SubmitButton } from "@/components/ui/submit-button";

import { submitHomeSearch } from "../lib/search-filter-flow";
import { wardText } from "../lib/search-text";
import { readChosenProvinceWards } from "../services/province-wards-api";
import type { PublicProvince, PublicWard } from "../types";

/**
 * The ward field: no province chosen (shown, disabled), the chosen province's wards being read (shown, disabled), its
 * wards (shown), or no field at all when that read failed or the province has no ward (E-26: no empty field, no
 * message).
 */
type WardField =
  | { kind: "idle" }
  | { kind: "reading" }
  | { kind: "ready"; wards: PublicWard[] }
  | { kind: "gone" };

/** A field of the box: 52 px high, 54 px from 760 px (V9-19 spec 5.3). */
const FIELD = "relative flex min-h-13 min-w-0 flex-1 items-center tablet:min-h-[54px]";

/**
 * A select without its native arrow, between the leading pin and the chevron; the 16 px font of the shared controls
 * below `sm` (UF-11), the design system's focus outline inside the box.
 */
const SELECT =
  "min-h-13 w-full min-w-0 cursor-pointer appearance-none truncate bg-transparent py-3 pr-11 pl-11 text-body text-ink sm:text-small tablet:min-h-[54px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:text-disabled-ink";

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className={FIELD}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <MapPinIcon size={18} className="pointer-events-none absolute left-4 text-ink-muted" />
      {children}
      <ChevronDownIcon size={18} className="pointer-events-none absolute right-4 text-ink-muted" />
    </div>
  );
}

/**
 * The home place form (listing-search E07-S8 spec 3.6, 6.3, 6.4; US-10 AC-4, BR-12, E-26; E07S8-D14, D18, P14, P18):
 * one labelled form, no heading and no paragraph; "Tỉnh/thành" ("Chọn tỉnh/thành" first) and "Xã/phường" ("Chọn
 * xã/phường" first, "{kind} {name}", disabled until a province is chosen), each with the pin and the chevron, in one
 * box with a divider; then "Tìm kiếm". With one province in the catalog it comes chosen with its wards (read on the
 * server); otherwise choosing a province reads its wards in the browser, anonymously, and a failed read or a province
 * without wards removes the ward field. "Tìm kiếm" opens the canonical address of the chosen place, page 1, default
 * order, by `router.push`; the form stores nothing and posts nowhere. Fully controlled, so React's reset after the
 * action keeps the choice while the search page opens.
 */
export function HomeSearchForm({
  provinces,
  chosen,
}: {
  provinces: PublicProvince[];
  chosen: { province: string; wards: PublicWard[] } | null;
}) {
  const s = useTranslations("ListingSearch");
  const t = useTranslations("ListingDetail");
  const router = useRouter();
  const provinceId = useId();
  const wardId = useId();
  const [province, setProvince] = useState(chosen?.province ?? "");
  const [ward, setWard] = useState("");
  const [field, setField] = useState<WardField>(chosen ? { kind: "ready", wards: chosen.wards } : { kind: "idle" });
  // The province of the latest choice: an answer for an earlier one is dropped.
  const latest = useRef(province);
  const [, formAction] = useActionState(
    (_state: null, formData: FormData) => submitHomeSearch(formData, { navigate: (href) => router.push(href) }),
    null,
  );

  function choose(code: string) {
    latest.current = code;
    setProvince(code);
    setWard("");
    if (code === "") return setField({ kind: "idle" });
    if (chosen && code === chosen.province) return setField({ kind: "ready", wards: chosen.wards });
    setField({ kind: "reading" });
    void readChosenProvinceWards(code).then((result) => {
      if (latest.current !== code) return;
      setField(result.kind === "ok" && result.items.length > 0 ? { kind: "ready", wards: result.items } : { kind: "gone" });
    });
  }

  return (
    <form
      action={formAction}
      onReset={(event) => event.preventDefault()}
      aria-label={s("homeForm.label")}
      className="mx-auto flex w-full max-w-[900px] flex-col gap-3 compact:flex-row"
    >
      <div className="flex min-w-0 flex-1 flex-col rounded-control border border-line-strong bg-surface compact:flex-row">
        <Field id={provinceId} label={s("homeForm.province")}>
          <select
            id={provinceId}
            name="province"
            value={province}
            onChange={(event) => choose(event.target.value)}
            className={SELECT}
          >
            <option value="">{s("homeForm.provinceEmpty")}</option>
            {provinces.map((item) => (
              <option key={item.code} value={item.code}>
                {item.name}
              </option>
            ))}
          </select>
        </Field>
        {field.kind === "gone" ? null : (
          <>
            <div aria-hidden className="h-px shrink-0 bg-line-subtle compact:h-auto compact:w-px" />
            <Field id={wardId} label={s("homeForm.ward")}>
              <select
                id={wardId}
                name="ward"
                value={ward}
                disabled={field.kind !== "ready"}
                onChange={(event) => setWard(event.target.value)}
                className={SELECT}
              >
                <option value="">{s("homeForm.wardEmpty")}</option>
                {field.kind === "ready"
                  ? field.wards.map((item) => (
                      <option key={item.code} value={item.code}>
                        {wardText(item, t)}
                      </option>
                    ))
                  : null}
              </select>
            </Field>
          </>
        )}
      </div>
      {/* The button fills its column: 52 px high (54 px from 760 px), 198.45 px wide beside the box from 900 px. */}
      <div className="flex min-h-13 tablet:min-h-[54px] compact:w-[198.45px] compact:shrink-0">
        <SubmitButton variant="action">
          <SearchIcon size={18} />
          {s("homeForm.submit")}
        </SubmitButton>
      </div>
    </form>
  );
}
