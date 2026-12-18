"use client";

import { useTranslations } from "next-intl";
import { useId } from "react";

import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

import { LISTING_REASONS, LISTING_STATES, type ListingFilterChange, type ListingListFilters } from "../lib/listing-list-state";
import { listingReasonKey } from "../lib/listing-list-text";
import { listingStateKey } from "../lib/listing-text";

/** A select's value of a boolean filter: "" for any, else "true" or "false". */
const booleanValue = (value: boolean | undefined) => (value === undefined ? "" : String(value));
const booleanOf = (value: string): boolean | null => (value === "" ? null : value === "true");

/**
 * The filters of the listing list (spec section 6, E06S16a-D5): State, Shown, Reason, Reconfirmation, Takedown mark and
 * the two agreement end dates, then "Clear filters". It is no form: the controls mirror the address, and each change goes
 * through `onChange`, which replaces the address. Only values the page knows can be chosen; the server decides which
 * listings match.
 */
export function ListingFilterPanel({
  filters,
  onChange,
  onClear,
}: {
  filters: ListingListFilters;
  onChange: (change: ListingFilterChange) => void;
  onClear: () => void;
}) {
  const t = useTranslations("ListingPublish");
  const id = useId();
  const ids = {
    state: `${id}-state`,
    visible: `${id}-visible`,
    reason: `${id}-reason`,
    reconfirmation: `${id}-reconfirmation`,
    takedown: `${id}-takedown`,
    from: `${id}-from`,
    to: `${id}-to`,
  };

  return (
    <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
      <FormField id={ids.state} label={t("list.filters.state")}>
        <Select
          id={ids.state}
          value={filters.state ?? ""}
          onChange={(event) => {
            const { value } = event.target;
            onChange({ state: LISTING_STATES.find((code) => code === value) ?? null });
          }}
        >
          <option value="">{t("list.filters.anyState")}</option>
          {LISTING_STATES.map((code) => (
            <option key={code} value={code}>
              {t(listingStateKey(code))}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField id={ids.visible} label={t("list.filters.shown")}>
        <Select
          id={ids.visible}
          value={booleanValue(filters.visible)}
          onChange={(event) => onChange({ visible: booleanOf(event.target.value) })}
        >
          <option value="">{t("list.filters.any")}</option>
          <option value="true">{t("list.shown")}</option>
          <option value="false">{t("list.notShown")}</option>
        </Select>
      </FormField>
      <FormField id={ids.reason} label={t("list.filters.reason")}>
        <Select
          id={ids.reason}
          value={filters.reason ?? ""}
          onChange={(event) => {
            const { value } = event.target;
            onChange({ reason: LISTING_REASONS.find((code) => code === value) ?? null });
          }}
        >
          <option value="">{t("list.filters.anyReason")}</option>
          {LISTING_REASONS.map((code) => (
            <option key={code} value={code}>
              {t(listingReasonKey(code))}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField id={ids.reconfirmation} label={t("list.filters.reconfirmation")}>
        <Select
          id={ids.reconfirmation}
          value={booleanValue(filters.reconfirmationDue)}
          onChange={(event) => onChange({ reconfirmationDue: booleanOf(event.target.value) })}
        >
          <option value="">{t("list.filters.any")}</option>
          <option value="true">{t("list.filters.due")}</option>
          <option value="false">{t("list.filters.notDue")}</option>
        </Select>
      </FormField>
      <FormField id={ids.takedown} label={t("list.filters.takedownMark")}>
        <Select
          id={ids.takedown}
          value={booleanValue(filters.takedownMarked)}
          onChange={(event) => onChange({ takedownMarked: booleanOf(event.target.value) })}
        >
          <option value="">{t("list.filters.any")}</option>
          <option value="true">{t("list.filters.openMark")}</option>
          <option value="false">{t("list.filters.noOpenMark")}</option>
        </Select>
      </FormField>
      <FormField id={ids.from} label={t("list.filters.endFrom")}>
        <Input
          id={ids.from}
          type="date"
          value={filters.agreementEndFrom ?? ""}
          onChange={(event) => onChange({ agreementEndFrom: event.target.value === "" ? null : event.target.value })}
        />
      </FormField>
      <FormField id={ids.to} label={t("list.filters.endTo")}>
        <Input
          id={ids.to}
          type="date"
          value={filters.agreementEndTo ?? ""}
          onChange={(event) => onChange({ agreementEndTo: event.target.value === "" ? null : event.target.value })}
        />
      </FormField>
      <div className="flex items-end">
        <Button variant="secondary" onClick={onClear}>
          {t("list.filters.clear")}
        </Button>
      </div>
    </div>
  );
}
