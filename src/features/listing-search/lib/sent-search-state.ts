// The last search sent from the search page, until its answer shows (listing-search E07-S9 spec 3.7 "Two quick
// choices"; E07S9-D7, P4; SV-391 item 6). While it waits, the filter form and the order form build the next address on
// it; the end of the wait ends it, whatever address the answer applies (after an inverted pair, or a text that is no
// amount, that can be the address from before).

/** A search sent (its canonical address), or the page's wait for an answer starting or ending. */
export type SentSearchEvent = { kind: "sent"; href: string } | { kind: "waiting"; waiting: boolean };

/** The search held after `event`: the one sent; kept while the page waits; none once the wait is over. */
export function nextSentSearch(sent: string | null, event: SentSearchEvent): string | null {
  if (event.kind === "sent") return event.href;
  return event.waiting ? sent : null;
}
