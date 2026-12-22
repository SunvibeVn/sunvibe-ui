"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

import { addFeeRow, checkedPlace, removeFeeRow, startFeeRows, syncFeeRows } from "../../lib/checklist/fee-rows-state";

type Fee = Record<string, unknown>;

const MAX_FEES = 10;

type FeeListProps = {
  label: string;
  fees: readonly Fee[];
  onChange(fees: Fee[]): void;
  /** The save check whose problems are on screen, by identity: another object is another check. */
  check: unknown;
  disabled?: boolean;
  /** The inputs of one fee. `place`: where the last check saw this fee, for its messages; null when it did not. */
  children(fee: Fee, index: number, place: number | null): ReactNode;
};

/**
 * The fees of G8 with "Add" and "Remove". Each row stays with its fee, so a removed fee takes the text typed in it and
 * its messages along (SV-324). After a removal the focus goes to the next fee, the last one, or "Add".
 */
export function FeeList({ label, fees, onChange, check, disabled, children }: FeeListProps) {
  const t = useTranslations("OwnerLeads");
  const [held, setHeld] = useState(() => startFeeRows(fees.length, check));
  const rows = syncFeeRows(held, fees.length, check);
  if (rows !== held) setHeld(rows);

  const list = useRef<HTMLDivElement>(null);
  const removedAt = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (removedAt.current === null) return;
    const removes = list.current?.querySelectorAll<HTMLButtonElement>("[data-remove-fee]") ?? [];
    const next = removes[Math.min(removedAt.current, removes.length - 1)];
    (next ?? list.current?.querySelector<HTMLButtonElement>("[data-add-fee]"))?.focus();
    removedAt.current = null;
  });

  return (
    <div ref={list} className="space-y-3">
      <p className="text-sm font-medium text-slate-700">{label}</p>
      {fees.map((fee, index) => (
        <div key={rows.ids[index]} className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-3">
          {children(fee, index, checkedPlace(rows, index))}
          <div className="sm:col-span-3">
            <Button
              variant="ghost"
              className="px-3 py-1"
              disabled={disabled}
              data-remove-fee
              onClick={() => {
                removedAt.current = index;
                setHeld(removeFeeRow(rows, index));
                onChange(fees.filter((_, at) => at !== index));
              }}
            >
              {t("checklist.terms.removeFee")}
            </Button>
          </div>
        </div>
      ))}
      {fees.length < MAX_FEES && (
        <Button
          variant="secondary"
          disabled={disabled}
          data-add-fee
          onClick={() => {
            setHeld(addFeeRow(rows));
            onChange([...fees, { name: "", amount: null, chargeUnit: null }]);
          }}
        >
          {t("checklist.terms.addFee")}
        </Button>
      )}
    </div>
  );
}
