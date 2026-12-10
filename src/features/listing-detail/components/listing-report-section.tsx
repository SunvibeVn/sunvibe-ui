"use client";

import { useTranslations } from "next-intl";
import { type MouseEvent, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";

import { ListingReportForm } from "./listing-report-form";

type ListingReportSectionProps = {
  /** The listing's code, sent with the report; never shown (W-1 counts the code once in the page). */
  code: string;
};

/**
 * The report button at the end of a listing page and its dialog (listing-detail E07-S2 spec 3.1; E07S2-D16; US-8 AC-1).
 * The dialog is mounted only while open, so the stored page holds the one button and nothing else; closing it discards
 * what was typed and gives the focus back to the button.
 */
export function ListingReportSection({ code }: ListingReportSectionProps) {
  const t = useTranslations("ListingDetail.report");
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement | null>(null);
  const returnFocus = useRef(false);

  // After the dialog is gone: a click does not focus a button in every browser, so the dialog's own return may land
  // on the body; the button takes the focus here.
  useEffect(() => {
    if (open || !returnFocus.current) return;
    returnFocus.current = false;
    opener.current?.focus();
  }, [open]);

  function show(event: MouseEvent<HTMLButtonElement>) {
    opener.current = event.currentTarget;
    setOpen(true);
  }

  function close() {
    returnFocus.current = true;
    setOpen(false);
  }

  return (
    <div className="flex">
      <Button variant="secondary" onClick={show}>
        {t("open")}
      </Button>
      {open && (
        <Dialog open onClose={close} title={t("title")} closeLabel={t("close")}>
          <ListingReportForm code={code} onDone={close} />
        </Dialog>
      )}
    </div>
  );
}
