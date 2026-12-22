import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";

import en from "@/i18n/messages/en.json";

import { A, B } from "../../lib/checklist/fixtures.test-support";

import { ChecklistProvider } from "./checklist-context";
import { useChecklistMedia, useUploadRows } from "./media-context";
import { pageController, photoList } from "./media-fixtures.test-support";
import { ChecklistMediaScope } from "./media-scope";

vi.mock("../../services/media-api", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listMedia: () => Promise.resolve({ ok: true, status: 200, replayed: false, data: photoList() }),
  createMedia: () => new Promise(() => undefined),
}));

function Photos() {
  const media = useChecklistMedia();
  const rows = useUploadRows();
  const pick = () => {
    media?.addFiles([new Blob(["x"])], { spaceId: null, category: "DETAIL", caption: null });
    media?.keepFiles([new Blob(["y"])]);
  };
  return <button onClick={pick}>{`${rows.length} uploads, ${media?.kept.length} kept`}</button>;
}
const pageOf = (userId: string) => (
  <NextIntlClientProvider locale="en" messages={en}>
    <ChecklistProvider value={pageController({ userId })}>
      <ChecklistMediaScope>
        <Photos />
      </ChecklistMediaScope>
    </ChecklistProvider>
  </NextIntlClientProvider>
);

describe("ChecklistMediaScope (survey-media spec 6.2)", () => {
  it("another user gets none of the files of the one before", async () => {
    const { rerender } = render(pageOf(A));
    await act(async () => undefined);
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByText("1 uploads, 1 kept")).toBeTruthy();

    rerender(pageOf(B));
    await act(async () => undefined);
    expect(screen.getByText("0 uploads, 0 kept")).toBeTruthy();
  });
});
