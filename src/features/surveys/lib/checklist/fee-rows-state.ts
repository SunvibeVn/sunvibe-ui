// The identity of the rows of a fee list (SV-324). A fee has no id of its own, so its row gets one here: a row that is
// removed takes its typed text and its messages with it, and they never move to the next fee.

export type FeeRows = {
  /** One id per fee, in the order of the list. */
  ids: readonly number[];
  nextId: number;
  /** The save check whose problems are on screen: its paths name each fee by its place at that time. */
  check: unknown;
  /** The ids at the time of `check`. */
  checked: readonly number[];
};

function freshIds(from: number, count: number): number[] {
  return Array.from({ length: count }, (_, at) => from + at);
}

export function startFeeRows(count: number, check: unknown): FeeRows {
  const ids = freshIds(0, count);
  return { ids, nextId: count, check, checked: ids };
}

/**
 * The rows for the list on screen. A length that did not come from `addFeeRow` or `removeFeeRow` is another list (a
 * discarded draft, a newer read): every row is new, and the last check says nothing about it.
 */
export function syncFeeRows(rows: FeeRows, count: number, check: unknown): FeeRows {
  const other = rows.ids.length !== count;
  if (!other && rows.check === check) return rows;
  const ids = other ? freshIds(rows.nextId, count) : rows.ids;
  return { ids, nextId: other ? rows.nextId + count : rows.nextId, check, checked: rows.check === check ? [] : ids };
}

export function addFeeRow(rows: FeeRows): FeeRows {
  return { ...rows, ids: [...rows.ids, rows.nextId], nextId: rows.nextId + 1 };
}

export function removeFeeRow(rows: FeeRows, index: number): FeeRows {
  return { ...rows, ids: rows.ids.filter((_, at) => at !== index) };
}

/** The place the last check knew this row by, or null for a row it did not see. */
export function checkedPlace(rows: FeeRows, index: number): number | null {
  const place = rows.checked.indexOf(rows.ids[index]);
  return place === -1 ? null : place;
}
