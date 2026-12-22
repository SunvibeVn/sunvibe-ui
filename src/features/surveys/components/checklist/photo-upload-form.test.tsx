import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { P1 } from "../../lib/checklist/fixtures.test-support";

import { inChecklist, mediaController } from "./media-fixtures.test-support";
import { PhotoUploadForm } from "./photo-upload-form";

const photo = (name: string) => new File(["x"], name, { type: "image/jpeg" });

function setup() {
  const addFiles = vi.fn();
  const media = mediaController({ addFiles });
  if (media.model === null) throw new Error("the fixture has a model");
  render(inChecklist(<PhotoUploadForm model={media.model} />, media));
  return { addFiles };
}

const pick = (label: "Choose photos" | "Take photo", ...files: File[]) =>
  fireEvent.change(screen.getByLabelText(label), { target: { files } });
const choose = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("PhotoUploadForm (survey-media spec 6.2 Upload)", () => {
  it("sends every picked file with the placement, category and caption on screen", () => {
    const { addFiles } = setup();
    choose(/^Evidence category/, "DETAIL");
    choose(/^Caption/, "Front gate");
    const files = [photo("a.jpg"), photo("b.jpg")];
    pick("Choose photos", ...files);

    expect(addFiles).toHaveBeenCalledTimes(1);
    expect(addFiles).toHaveBeenCalledWith(files, { spaceId: null, category: "DETAIL", caption: "Front gate" });
  });

  it("takes a camera photo the same way", () => {
    const { addFiles } = setup();
    choose(/^Evidence category/, "EXTERIOR_ACCESS");
    pick("Take photo", photo("camera.jpg"));

    expect(addFiles).toHaveBeenCalledWith([expect.any(File)], { spaceId: null, category: "EXTERIOR_ACCESS", caption: null });
  });

  it("asks for the category again after the placement changed", () => {
    setup();
    choose(/^Evidence category/, "DETAIL");
    choose(/^Placement/, P1);

    expect((screen.getByLabelText(/^Evidence category/) as HTMLSelectElement).value).toBe("");
  });

  it("says a category is needed when a file is picked without one", () => {
    const { addFiles } = setup();
    pick("Take photo", photo("camera.jpg"));

    expect(addFiles).not.toHaveBeenCalled();
    expect(screen.getByText("Choose a category first.")).toBeTruthy();
    expect(screen.getByLabelText(/^Evidence category/).getAttribute("aria-invalid")).toBe("true");
  });
});
