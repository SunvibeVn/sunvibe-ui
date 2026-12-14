import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";

import en from "@/i18n/messages/en.json";

import { paperRecordLines } from "../lib/paper-record-model";
import type { BrokerageAgreementPaperRecord } from "../types";

import { PaperRecordPanel } from "./paper-record-panel";

const p = en.BrokerageAgreement.paperRecord;

const SIGNED: BrokerageAgreementPaperRecord = {
  outcome: "SIGNED",
  recordedAt: "2026-12-09T02:00:00Z",
  documentType: "ANNEX",
  documentNumber: "PL-2026/014",
  signedOn: "2026-12-08",
  ownerSignatoryName: "Tran Thi B",
  sunvibeSignatoryName: "Nguyen Van A",
  sunvibeSignatoryTitle: "Director",
};

function renderPanel(record: BrokerageAgreementPaperRecord): HTMLElement {
  const lines = paperRecordLines(record);
  if (lines === null) throw new Error("expected the lines of a SIGNED record");
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <PaperRecordPanel lines={lines} />
    </NextIntlClientProvider>,
  );
  return screen.getByRole("group", { name: p.document });
}

const texts = (panel: HTMLElement, selector: string) => Array.from(panel.querySelectorAll(selector)).map((node) => node.textContent);

describe("PaperRecordPanel (brokerage-agreement E05-S11, spec section 6, S11-D12)", () => {
  it("paperRecordPanel_signedRecord_readOnlyValues: the document's type, number, signing date, the owner's signatory and Sunvibe's signatory with the title, as text only", () => {
    const panel = renderPanel(SIGNED);
    expect(texts(panel, "dt")).toEqual([
      p.panel.documentType,
      p.panel.number,
      p.panel.signedOn,
      p.panel.ownerSignatory,
      p.panel.sunvibeSignatory,
    ]);
    expect(texts(panel, "dd")).toEqual([p.ANNEX, "PL-2026/014", "8 Dec 2026", "Tran Thi B", "Nguyen Van A, Director"]);
    expect(panel.querySelectorAll("input, textarea, select, button")).toHaveLength(0);
  });

  it("paperRecordPanel_partialRecord_presentValuesOnly: a value the answer leaves out has no line; a name without its title reads alone", () => {
    const panel = renderPanel({ outcome: "SIGNED", documentType: "CONTRACT", sunvibeSignatoryName: "Nguyen Van A" });
    expect(texts(panel, "dt")).toEqual([p.panel.documentType, p.panel.sunvibeSignatory]);
    expect(texts(panel, "dd")).toEqual([p.CONTRACT, "Nguyen Van A"]);
  });
});
