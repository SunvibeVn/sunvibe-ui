import type { LeadDetail } from "@/features/lead-shared";

/** The requirement changes that came with the lead: how many the lead has in all, and the cycle of the oldest one shown. */
export type NewestIntentChanges = { total: number; lowestCycle: number };

/** Null when the lead has no changes, or does not say how many there are: then there is nothing older to ask for. */
export function newestIntentChanges(lead: Pick<LeadDetail, "intentChanges" | "intentChangesTotal">): NewestIntentChanges | null {
  // Oldest first.
  const lowestCycle = lead.intentChanges?.[0]?.newIntentCycle;
  const total = lead.intentChangesTotal;
  return total === undefined || lowestCycle === undefined ? null : { total, lowestCycle };
}
