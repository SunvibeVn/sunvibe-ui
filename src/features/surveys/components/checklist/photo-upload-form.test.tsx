import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { P1 } from "../../lib/checklist/fixtures.test-support";

import { NO_AUTOSAVE } from "./checklist-context";
import { inChecklist, mediaController, pageController } from "./media-fixtures.test-support";
import { PhotoUploadForm } from "./photo-upload-form";

const photo = (name: string) => new File(["x"], name, { type: "image/jpeg" });

function setup(page = pageController()) {
  const addFiles = vi.fn();
  const media = mediaController({ addFiles });
  if (media.model === null) throw new Error("the fixture has a model");
  render(inChecklist(<PhotoUploadForm model={media.model} />, media, page));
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

  it("takePhotoPressed_callsLeaving_choosePhotosDoesNot (survey-checklist AS-3)", () => {
    const leaving = vi.fn();
    setup(pageController({ autosave: { ...NO_AUTOSAVE, leaving } }));
    fireEvent.click(screen.getByLabelText("Choose photos"));
    expect(leaving).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("Take photo"));
    expect(leaving).toHaveBeenCalledTimes(1);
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

describe("PhotoUploadForm: a photo taken before its category is kept (SV-194)", () => {
  afterEach(() => vi.restoreAllMocks());

  /** The form over a page that keeps the files, as `useMedia` does. */
  function setupKeeping() {
    const addFiles = vi.fn();
    function Page() {
      const [kept, setKept] = useState<readonly Blob[]>([]);
      const media = mediaController({
        addFiles,
        kept,
        keepFiles: (files) => setKept((before) => [...before, ...files]),
        dropKept: () => setKept([]),
      });
      return inChecklist(media.model === null ? null : <PhotoUploadForm model={media.model} />, media);
    }
    render(<Page />);
    return { addFiles };
  }

  it("keeps the photo, says so, moves to the category, and uploads it once the category is chosen", () => {
    const { addFiles } = setupKeeping();
    const shot = photo("camera.jpg");
    pick("Take photo", shot);

    expect(addFiles).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("1 photo is kept here and not uploaded yet.");
    expect(document.activeElement).toBe(screen.getByLabelText(/^Evidence category/));

    expect(screen.getByText("Choose a category, then upload.")).toBeTruthy();
    choose(/^Evidence category/, "DETAIL");
    expect(addFiles).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Upload 1 photo" }));
    expect(addFiles).toHaveBeenCalledTimes(1);
    expect(addFiles).toHaveBeenCalledWith([shot], { spaceId: null, category: "DETAIL", caption: null });
    expect(screen.queryByRole("button", { name: /^Upload \d/ })).toBeNull();
  });

  it("keeps every photo of a library pick and of the next shots, in order", () => {
    const { addFiles } = setupKeeping();
    const picked = [photo("a.jpg"), photo("b.jpg")];
    const shot = photo("c.jpg");
    pick("Choose photos", ...picked);
    pick("Take photo", shot);
    choose(/^Evidence category/, "EXTERIOR_ACCESS");
    fireEvent.click(screen.getByRole("button", { name: "Upload 3 photos" }));
    expect(addFiles).toHaveBeenCalledWith([...picked, shot], { spaceId: null, category: "EXTERIOR_ACCESS", caption: null });
  });

  it("asks again, still keeping the photo, when it is sent without a category", () => {
    const { addFiles } = setupKeeping();
    pick("Take photo", photo("camera.jpg"));
    choose(/^Evidence category/, "DETAIL");
    choose(/^Placement/, P1);
    fireEvent.click(screen.getByRole("button", { name: "Upload 1 photo" }));

    expect(addFiles).not.toHaveBeenCalled();
    expect(screen.getByText("Choose a category first.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Upload 1 photo" })).toBeTruthy();
  });

  it("keeps the photo when the caption is refused, and moves to the caption", () => {
    const { addFiles } = setupKeeping();
    choose(/^Evidence category/, "DETAIL");
    choose(/^Caption/, "Call 0901234567");
    pick("Take photo", photo("camera.jpg"));
    expect(addFiles).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByLabelText(/^Caption/));

    choose(/^Caption/, "Front gate");
    fireEvent.click(screen.getByRole("button", { name: "Upload 1 photo" }));
    expect(addFiles).toHaveBeenCalledWith([expect.any(File)], { spaceId: null, category: "DETAIL", caption: "Front gate" });
  });

  it("says where the kept photos go, because the placement may have changed since they were taken", () => {
    setupKeeping();
    pick("Take photo", photo("camera.jpg"));
    choose(/^Placement/, P1);
    choose(/^Evidence category/, "DETAIL");
    expect(screen.getByText("They go to: Space P1 · Detail.")).toBeTruthy();
    choose(/^Placement/, "asset");
    choose(/^Evidence category/, "EXTERIOR_ACCESS");
    expect(screen.getByText("They go to: Asset (whole property) · Exterior and access.")).toBeTruthy();
  });

  it("drops the kept photos only when the user says so, and says it twice: a camera photo may exist nowhere else", () => {
    const { addFiles } = setupKeeping();
    pick("Take photo", photo("camera.jpg"));
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(confirm).toHaveBeenCalledWith("Discard 1 photo? It was not uploaded and may not be in the phone's gallery.");
    expect(screen.getByRole("button", { name: "Upload 1 photo" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(screen.queryByRole("button", { name: /^Upload \d/ })).toBeNull();
    expect(addFiles).not.toHaveBeenCalled();
  });
});
