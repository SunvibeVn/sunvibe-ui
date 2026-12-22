import "server-only";

import en from "./messages/en.json";
import vi from "./messages/vi.json";

// Which texts each part of the app sends to the browser (SV-026). Client components read them from the nearest provider;
// server components read the whole catalogue and need nothing here.
//
// A namespace that is not named in this file is sent: to every page when it is in vi.json, to the workspace when it is in
// en.json. So a new one works before anybody edits this file. Name it here to keep it off the pages that do not use it:
// - no client component reads it: VI_SERVER_ONLY or EN_SERVER_ONLY;
// - one area alone reads it: AREA_NAMESPACES, and that area's layout sends it.
// area-messages.test.ts fails when a client component reads a namespace that its page is not sent.

type Vi = typeof vi;
type En = typeof en;

const VI_SERVER_ONLY = ["Home", "NotFound", "SiteFooter", "TestEnvironment"] as const satisfies readonly (keyof Vi)[];
const EN_SERVER_ONLY = ["NotFound", "SiteError", "SiteFooter", "TestEnvironment"] as const satisfies readonly (keyof En)[];

/** The Vietnamese namespaces that only one area sends, on top of what the root layout sends. */
const AREA_NAMESPACES = {
  /** The home page and the public listing pages: the search form is on both. */
  "public-site": ["ListingDetail", "ListingSearch"],
  "list-with-us": ["OwnerIntake"],
} as const satisfies Record<string, readonly (keyof Vi)[]>;

function pick<T extends object, K extends keyof T>(messages: T, names: readonly K[]): Pick<T, K> {
  return Object.fromEntries(names.map((name) => [name, messages[name]])) as Pick<T, K>;
}

function omit<T extends object, K extends keyof T>(messages: T, names: readonly K[]): Omit<T, K> {
  return Object.fromEntries(Object.entries(messages).filter(([name]) => !names.includes(name as K))) as Omit<T, K>;
}

const AREA_MESSAGES = {
  root: omit(vi, [...VI_SERVER_ONLY, ...Object.values(AREA_NAMESPACES).flat()]),
  "public-site": pick(vi, AREA_NAMESPACES["public-site"]),
  "list-with-us": pick(vi, AREA_NAMESPACES["list-with-us"]),
  /** English, and alone: the workspace replaces the root messages (C-41). */
  workspace: omit(en, EN_SERVER_ONLY),
  /** English, and alone, as the rest of `/account`: its own texts, not the staff ones. */
  "property-confirmations": {
    Session: en.Session,
    InventoryIntake: { account: en.InventoryIntake.account, assetType: en.InventoryIntake.assetType },
  },
};

export type MessageArea = keyof typeof AREA_MESSAGES;

/** The messages one area sends. Call it with a literal: area-messages.test.ts reads the area from the source. */
export function messagesFor<A extends MessageArea>(area: A): (typeof AREA_MESSAGES)[A] {
  return AREA_MESSAGES[area];
}
