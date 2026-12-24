import { describe, expect, it } from "vitest";

import { type SentSearchEvent, nextSentSearch } from "./sent-search-state";

// The last search sent from the search page, until its answer shows (listing-search E07-S9 spec 3.7 "Two quick
// choices"; E07S9-D7, P4; SV-391 item 6): the forms build the next address from it while it waits, and the end of the
// wait ends it, whatever address the answer applies.
const A = "/rentals/long-term?province=48&ward=20194";
const B = "/rentals/long-term?province=48&ward=20194&sort=rent-asc";
/** The address applied before: an inverted pair or a text that is no amount can send it again. */
const BEFORE = "/rentals/long-term?province=48";

const sent = (href: string): SentSearchEvent => ({ kind: "sent", href });
const waiting = (on: boolean): SentSearchEvent => ({ kind: "waiting", waiting: on });

/** The search held after each event, from none. */
function walk(events: SentSearchEvent[]): Array<string | null> {
  const held: Array<string | null> = [];
  let current: string | null = null;
  for (const event of events) {
    current = nextSentSearch(current, event);
    held.push(current);
  }
  return held;
}

describe("sent-search-state", () => {
  it("sentSearch_countsUntilItsAnswerShows", () => {
    // Sent A; it waits; B is sent before A's answer; one wait for both; the answer shows.
    expect(walk([sent(A), waiting(true), sent(B), waiting(true), waiting(false)])).toEqual([A, A, B, B, null]);

    // The same when the address of the answer equals the one from before: the end of the wait ends it, not a change of
    // the applied address.
    expect(walk([sent(BEFORE), waiting(true), sent(BEFORE), waiting(true), waiting(false)])).toEqual([BEFORE, BEFORE, BEFORE, BEFORE, null]);

    // Nothing sent: a wait holds no search.
    expect(walk([waiting(true), waiting(false)])).toEqual([null, null]);
  });
});
