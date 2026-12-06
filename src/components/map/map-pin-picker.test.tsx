import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// Leaflet needs a real browser: the dynamic map becomes a plain stand-in that shows its accessible name.
vi.mock("next/dynamic", () => ({
  default: () =>
    function LeafletMapStandIn({ label }: { label: string }) {
      return <div data-testid="leaflet-map" aria-label={label} />;
    },
}));

import { type MapPinLabels, MapPinPicker } from "./map-pin-picker";

const LABELS: MapPinLabels = {
  label: "Property location",
  hint: "Drag the pin to the property.",
  loading: "Loading map",
  failed: "The map failed to load",
  specialZone: "No map for this special zone ward.",
  clear: "Remove pin",
  locate: "Use current location",
  locating: "Locating",
  pinOutOfArea: "The pin is outside the area.",
  outOfArea: "You are outside the area.",
  denied: "Location denied.",
  locationFailed: "Location failed.",
  unsupported: "Location unsupported.",
};

const IDS = { group: "place-latitude", inner: "place-longitude", label: "place-location-label" };
const PIN = { latitude: 16.05, longitude: 108.2 };

// Pin (design-system-foundation spec 6.4, U-33): the picker's ids, names, buttons and messages, on /list-with-us and in
// the survey place fields.
describe("MapPinPicker (pin)", () => {
  it("mapPinPicker_labelsIdsAndMessages", () => {
    const first = render(<MapPinPicker labels={LABELS} ids={IDS} onChange={() => {}} />);
    const group = screen.getByRole("group");
    expect(group.id).toBe(IDS.group);
    expect(group.getAttribute("aria-labelledby")).toBe(IDS.label);
    expect(group.getAttribute("aria-describedby")).toBe(`${IDS.group}-hint`);
    expect(document.getElementById(IDS.inner)).not.toBeNull();
    expect(document.getElementById(IDS.label)?.textContent).toBe(LABELS.label);
    expect(document.getElementById(`${IDS.group}-hint`)?.textContent).toBe(LABELS.hint);
    expect(screen.getByTestId("leaflet-map").getAttribute("aria-label")).toBe(LABELS.label);
    expect(screen.getByRole("button", { name: LABELS.locate })).toBeTruthy();
    expect(screen.queryByRole("button", { name: LABELS.clear })).toBeNull();
    first.unmount();

    const pinned = render(<MapPinPicker labels={LABELS} ids={IDS} value={PIN} onChange={() => {}} error="Pin refused." />);
    expect(screen.getByRole("group").getAttribute("aria-describedby")).toBe(`${IDS.group}-error`);
    expect(document.getElementById(`${IDS.group}-error`)?.textContent).toBe("Pin refused.");
    expect(screen.getByRole("button", { name: LABELS.clear })).toBeTruthy();
    pinned.unmount();

    const readOnly = render(<MapPinPicker labels={LABELS} ids={IDS} value={PIN} onChange={() => {}} readOnly />);
    expect((screen.getByRole("button", { name: LABELS.locate }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: LABELS.clear }) as HTMLButtonElement).disabled).toBe(true);
    readOnly.unmount();

    render(<MapPinPicker labels={LABELS} ids={IDS} onChange={() => {}} disabled />);
    expect(document.getElementById(`${IDS.group}-hint`)?.textContent).toBe(LABELS.specialZone);
    expect(screen.queryByTestId("leaflet-map")).toBeNull();
    expect(screen.queryByRole("button", { name: LABELS.locate })).toBeNull();
  });
});
