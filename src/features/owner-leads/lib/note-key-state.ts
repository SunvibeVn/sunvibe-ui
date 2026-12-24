import type { DraftStore } from "@/features/lead-shared/client";
import { newIdempotencyKey } from "@/lib/api/idempotency-key";

/** The Idempotency-Key of the note a person is writing on one lead (SV-245). */
export type NoteKeys = {
  /** The key of this text: the same for every sending of it, a new one as soon as the text differs. */
  keyFor(text: string): string;
  /** The key kept now, if any. */
  held(): string | undefined;
  /** The text the key kept now was made for: the entry that went out and has no answer yet. */
  sent(): string | undefined;
  /**
   * Forgets the key: the note was saved, the server refused the key, or the person changed or gave up the text. The same
   * words typed again later are another note ("called, no answer" twice), and an old key would get the first one back.
   * With `key` only that one goes: a late answer leaves the key of a note written since.
   */
  drop(key?: string): void;
};

/**
 * Keeps the key beside the draft of the note, in the tab's drafts: a retry after the row was closed or the page was left
 * and opened again still sends the same key, and a sign-out drops the key with the text. The text of the last sending
 * is kept with it, because the server refuses a key that comes with another note.
 */
export function createNoteKeys(
  drafts: Pick<DraftStore, "get" | "set" | "clear">,
  owner: { userId: string; leadId: string },
  newKey: () => string = () => newIdempotencyKey(),
): NoteKeys {
  const place = { userId: owner.userId, leadId: owner.leadId, form: "noteKey" } as const;
  const kept = (): [key: string, text: string] | null => JSON.parse(drafts.get(place) ?? "null");
  const held = () => kept()?.[0];
  return {
    keyFor(text) {
      const last = kept();
      if (last !== null && last[1] === text) return last[0];
      const key = newKey();
      drafts.set(place, JSON.stringify([key, text]));
      return key;
    },
    held,
    sent: () => kept()?.[1],
    drop: (key) => {
      if (key === undefined || key === held()) drafts.clear(place);
    },
  };
}
