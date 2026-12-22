import type { ChecklistContent, ChecklistInput } from "../../types";
import { B, P1, P2, siteMeta } from "./fixtures.test-support";

// A checklist with a value of its own in every unit of every group, so that a unit sent under another name, or not at
// all, shows. `FULL_INPUT` is written by hand: it is what a save of the untouched content must send. Tests only.

const seen = <V>(value: V) => ({ state: "VALUE" as const, value, naReason: null });
const notApplicable = (naReason: string) => ({ state: "NOT_APPLICABLE" as const, value: null, naReason });
/** A value the owner told B, who passed it on in a message of its own. */
const told = <V>(value: V, message: string) => ({
  state: "VALUE" as const,
  value,
  naReason: null,
  source: "OWNER_STATED" as const,
  confirmedOn: "2026-10-20",
  receivedByUserId: B,
  relayBasis: `Message on ${message}`,
});
const toldItem = (message: string) => {
  const { source, confirmedOn, receivedByUserId, relayBasis } = told(null, message);
  return { source, confirmedOn, receivedByUserId, relayBasis };
};
const inspected = (note: string) => seen({ result: "INSPECTED" as const, noneObserved: false, note, notEnteredReason: null });
const vnd = (amount: number) => ({ amount, currency: "VND" });
const charge = (amount: number, message: string) =>
  told({ basis: "AMOUNT" as const, amount: vnd(amount), chargeUnit: "PER_MONTH" as const, note: `Note on ${message}` }, message);
const fee = (name: string, amount: number) => ({ name, amount: vnd(amount), chargeUnit: "ONE_OFF" as const });

/** The body of every group for the spaces P1 and P2 of a PARTS rental. */
export const FULL_INPUT: ChecklistInput = {
  identification: {
    observedAddress: told({ addressText: "12 Le Duan", provinceCode: "48", wardCode: "20242", latitude: 16.05, longitude: 108.2 }, "address"),
    differenceNote: "Another gate than the lead says",
    propertyType: seen("VILLA"),
    fit: seen({ assessment: "IN_SCOPE", reason: "Long stay is allowed" }),
    rentalScope: "PARTS",
    spaces: [
      { spaceId: P1, code: "R1", location: "Floor 1", description: "Front room" },
      { spaceId: P2, code: "R2", location: "Floor 2", description: null },
    ],
    otherPartsNote: "The owner keeps floor 3",
    generalNote: "Gate is blue",
  },
  parts: {
    accessRoute: seen("Lane from the main road"),
    sharedAreas: notApplicable("Nothing is shared"),
    totalFloors: told(4, "floors"),
    spaces: [P1, P2].map((spaceId, index) => ({
      spaceId,
      floor: seen(`Level ${index + 1}`),
      privateAreas: seen(`Balcony ${index + 1}`),
      actualAccess: seen({ extent: "ENTERED_PART", note: `Locked cupboard ${index + 1}` }),
    })),
  },
  dimensions: {
    spaces: [P1, P2].map((spaceId, index) => ({
      spaceId,
      area: told(35.5 + index, `area ${index}`),
      bedrooms: told(3 + index, `bedrooms ${index}`),
      privateBathrooms: told(1 + index, `bathrooms ${index}`),
      sharedBathroomUse: told(index === 0 ? "YES" : "NO", `shared bathroom ${index}`),
      layoutNote: `Layout ${index + 1}`,
    })),
  },
  condition: {
    sharedKitchen: inspected("Shared kitchen is worn"),
    sharedBathroom: inspected("Shared bathroom leaks"),
    spaces: [P1, P2].map((spaceId, index) => ({
      spaceId,
      occupancy: seen(index === 0 ? "OCCUPIED" : "VACANT"),
      expectedVacantFrom: told(`2026-11-0${index + 1}`, `vacant ${index}`),
      availableFrom: told(`2026-12-0${index + 1}`, `available ${index}`),
      mainSpace: inspected(`Main ${index + 1}`),
      kitchen: inspected(`Kitchen ${index + 1}`),
      bathroom: inspected(`Bathroom ${index + 1}`),
    })),
  },
  safety: {
    egress: seen("One stair"),
    accessRestrictions: seen({ noneObserved: false, note: "Gate closes at 23:00" }),
    hazards: seen([
      {
        hazardId: "H1",
        spaceId: P1,
        previous: { checklistId: "C0", hazardId: "H0" },
        description: "Loose railing",
        severity: "IMPORTANT",
        status: "OWNER_REPORTED_FIXED",
        statusNote: "Owner says welded",
        ownerReportedOn: "2026-10-21",
        receivedByUserId: B,
        relayBasis: "Message on the railing",
      },
      {
        hazardId: "H2",
        spaceId: null,
        previous: null,
        description: "Wet floor",
        severity: "MINOR",
        status: "OPEN",
        statusNote: null,
        ownerReportedOn: null,
        receivedByUserId: null,
        relayBasis: null,
      },
    ]),
  },
  amenities: {
    sharedItems: [{ code: "ELEVATOR", presence: "NO", ...toldItem("elevator") }],
    spaces: [P1, P2].map((spaceId, index) => ({
      spaceId,
      furnishing: told(index === 0 ? "BASIC" : "UNFURNISHED", `furnishing ${index}`),
      items: [{ code: index === 0 ? "BED" : "DESK", presence: "YES", ...toldItem(`item ${index}`) }],
    })),
    otherItems: [{ itemId: "X1", label: "Fan", spaceId: P2, presence: "NO", ...toldItem("fan") }],
  },
  terms: {
    common: {
      electricity: charge(1, "electricity"),
      water: charge(2, "water"),
      internet: charge(3, "internet"),
      parking: charge(4, "parking"),
      serviceFee: charge(5, "service fee"),
      otherFees: told([fee("Cleaning", 6)], "other fees"),
      houseRules: told("No smoking", "house rules"),
      pets: told({ policy: "CONDITIONAL", note: "Small ones" }, "pets"),
      handoverMaintenance: told("Owner repairs", "handover"),
    },
    spaces: [P1, P2].map((spaceId, index) => ({
      spaceId,
      monthlyRent: told({ ...vnd(5_000_000 + index), unit: "MONTH" }, `rent ${index}`),
      deposit: told({ basis: "MONTHS", months: 2 + index, amount: null }, `deposit ${index}`),
      paymentPeriodMonths: told(3 + index, `period ${index}`),
      minimumTermMonths: told(6 + index, `minimum ${index}`),
      chargeOverrides:
        index === 0
          ? {
              electricity: charge(11, "electricity of P1"),
              water: charge(12, "water of P1"),
              internet: charge(13, "internet of P1"),
              parking: charge(14, "parking of P1"),
              serviceFee: charge(15, "service fee of P1"),
            }
          : { electricity: null, water: null, internet: null, parking: null, serviceFee: null },
      spaceFees: index === 0 ? told([fee("Key", 16)], "space fees") : null,
    })),
  },
};

/** `value` as a read returns it: every unit, list entry and wrapper carries its `meta`. */
function withMeta(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withMeta);
  if (value === null || typeof value !== "object") return value;
  const copy = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withMeta(item)]));
  const isUnit = "state" in value || "presence" in value || "severity" in value || "location" in value;
  return isUnit ? { ...copy, meta: siteMeta() } : copy;
}

/** The stored content that `FULL_INPUT` is the body of, with the fields only a read has. */
export function fullContent(): ChecklistContent {
  const content = withMeta(FULL_INPUT) as ChecklistContent;
  Object.assign(content.identification, {
    difference: { fromLead: true, fromMeetingPlace: false },
    provinceName: "Da Nang",
    wardName: "Hai Chau",
    fieldMeta: { differenceNote: siteMeta(), otherPartsNote: siteMeta(), generalNote: siteMeta(), rentalScope: siteMeta() },
  } satisfies ChecklistContent["identification"]);
  for (const space of content.dimensions.spaces ?? []) space.fieldMeta = { layoutNote: siteMeta() };
  for (const hazard of content.safety.hazards?.value ?? []) hazard.receivedByName = "Binh Leader";
  return content;
}
