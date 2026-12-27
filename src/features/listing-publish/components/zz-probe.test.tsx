// Throwaway probe, never merged: can any timing of a hide and a show above the real listing page leave it on a loading
// line, and with how many reads? Random answers, hides and refreshes, with and without StrictMode.
import { NextIntlClientProvider } from "next-intl";
import { Activity, lazy, type ReactNode, startTransition, StrictMode, Suspense, use, useDeferredValue, useState, version } from "react";
import { createRoot } from "react-dom/client";
import { it, vi } from "vitest";

import en from "@/i18n/messages/en.json";

const LISTING = {
  code: "TD-7K3M-Q9TX",
  state: "UNPUBLISHED",
  transactionType: "LONG_TERM_RENT",
  unitId: "01JE000000000000000000000U",
  agreementId: "01JF000000000000000000000A",
  createdAt: "2026-11-20T03:15:00Z",
  dataVersion: 0,
  viewerIsAssignedSale: true,
  openRevisionNo: 3,
  revisions: [
    { revisionNo: 3, status: "DRAFT", createdAt: "2026-11-22T04:00:00Z" },
    { revisionNo: 2, status: "NEEDS_CHANGES", createdAt: "2026-11-21T03:15:00Z" },
  ],
  hasOlderRevisions: false,
};
const ANSWERS: Record<string, unknown> = {
  listing: LISTING,
  freshness: {
    confirmedOn: "2027-03-01",
    reconfirmFrom: "2027-03-11",
    validThrough: "2027-03-15",
    reconfirmationDue: true,
    deadlinePassed: true,
    latest: {
      contactDate: "2027-03-01",
      recordedAt: "2027-03-01T02:10:00Z",
      channel: "CALL",
      outcome: "AVAILABLE",
      termsStillApply: true,
      unitUnchanged: true,
      valid: true,
      note: null,
    },
  },
  publication: {
    state: "PUBLISHED",
    dataVersion: 9,
    live: { revisionNo: 2, wentLiveAt: "2026-11-22T03:00:00Z", display: { holds: true, reasons: [], reasonGroups: [] } },
    approved: null,
    viewerMayPutLive: false,
    viewerMayCopy: false,
  },
  stops: {
    state: "PUBLISHED",
    dataVersion: 7,
    pause: null,
    takedown: null,
    liveRevisionNo: 1,
    approvedRevisionNo: null,
    viewerMayPause: true,
    viewerMayResume: false,
    viewerMayTakeDown: true,
    viewerMayReinstate: false,
    reinstateNotEligibleReasons: [],
  },
  archive: { archived: false, reasonGroup: null, note: null, archivedAt: null, bySystem: null, stateBefore: null, viewerMayArchive: true },
  "takedown-marks": { count: 1, detailsShown: false, marks: [] },
  "terms-sources": {
    ended: false,
    inEffect: {
      monthlyRent: { amount: 4500000, currency: "VND", unit: "MONTH" },
      deposit: { basis: "MONTHS", months: 2, amount: null, currency: null },
      minimumTermMonths: 6,
      paymentPeriodMonths: 1,
      mandatoryFees: [],
    },
    pending: null,
  },
  decision: {
    outcome: "NEEDS_CHANGES",
    decidedAt: "2026-11-22T03:00:00Z",
    checklistVersion: null,
    changeReasons: ["MISSING_INFORMATION"],
    notAcceptedPhotoIds: [],
    rejectionGroup: null,
    note: "Note",
  },
  revision: {
    revisionNo: 3,
    status: "DRAFT",
    createdAt: "2026-11-22T04:00:00Z",
    updatedAt: "2026-11-22T05:00:00Z",
    title: "Title",
    description: null,
    features: {
      furnishing: null,
      airConditioner: true,
      waterHeater: false,
      fridge: false,
      washingMachine: null,
      kitchen: null,
      balcony: false,
      elevator: false,
      motorbikeParking: false,
      carParking: false,
      internet: false,
      pets: null,
      noSharedLandlord: false,
      flexibleHours: false,
    },
    termsSnapshot: null,
    unitSnapshot: null,
    submittedAt: null,
    dataVersion: 4,
    problems: [],
  },
  photos: {
    revisionNo: 3,
    photos: [],
    consent: { interior: true, exterior: false, advertisingAllowed: true },
    limit: 20,
    mayUpload: false,
    intakePaused: false,
    servingEnabled: true,
  },
};

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const upTo = (ms: number) => wait(Math.random() * ms);
/** The reads of each listing, by the last part of the path. */
const reads = vi.hoisted(() => new Map<string, Record<string, number>>());
/** The reads of each listing that have no answer yet. */
const waiting = vi.hoisted(() => new Map<string, number>());

vi.mock("@/features/auth/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/auth/client")>()),
  callApi: async (run: (client: unknown) => unknown) => {
    let what = "";
    let listingId = "";
    const get = (path: string, options: { params: { path: { listingId: string } } }) => {
      const last = path.split("/").pop() ?? "";
      what = last === "{listingId}" ? "listing" : last === "{revisionNo}" ? "revision" : last;
      listingId = options.params.path.listingId;
      return Promise.resolve({});
    };
    run({ GET: get });
    const seen = reads.get(listingId) ?? {};
    seen[what] = (seen[what] ?? 0) + 1;
    reads.set(listingId, seen);
    waiting.set(listingId, (waiting.get(listingId) ?? 0) + 1);
    await upTo(25);
    waiting.set(listingId, (waiting.get(listingId) ?? 1) - 1);
    const data = ANSWERS[what];
    if (!data) return { ok: false, kind: "http", status: 500, code: "INTERNAL_ERROR", fieldErrors: [] };
    return { ok: true, status: 200, replayed: false, data: { ...(data as object), listingId } };
  },
}));

import { ListingDetailView } from "./listing-detail-view";

type Data = { rsc: ReactNode | Promise<ReactNode>; first: ReactNode | Promise<ReactNode> };

/** As Next's InnerLayoutRouter: the segment's node or a promise of it, switched through useDeferredValue. */
function Segment({ data }: { data: Data }) {
  const rsc = useDeferredValue(data.rsc, data.first);
  return rsc instanceof Promise ? use(rsc) : rsc;
}

function Gate({ on }: { on: Promise<void> | null }) {
  if (on) use(on);
  return null;
}

/** The page as the stream client gives it: a boundary around a node that may still be on its way. */
function pageNode(listingId: string, late: number): ReactNode {
  const node = <ListingDetailView key={listingId} listingId={listingId} />;
  if (late === 0) return <Suspense>{node}</Suspense>;
  const coming = lazy(async () => {
    await wait(late);
    return { default: node as never };
  });
  return <Suspense>{coming as unknown as ReactNode}</Suspense>;
}

type Controls = { gate(on: Promise<void> | null): void; mode(next: "visible" | "hidden"): void; data(next: Data): void };

function Harness({ first, controls }: { first: Data; controls: Controls }) {
  const [gate, setGate] = useState<Promise<void> | null>(null);
  const [mode, setMode] = useState<"visible" | "hidden">("visible");
  const [data, setData] = useState(first);
  Object.assign(controls, { gate: setGate, mode: setMode, data: setData });
  return (
    <Activity mode={mode}>
      <Suspense>
        <Segment data={data} />
        <Gate on={gate} />
      </Suspense>
    </Activity>
  );
}

/** What a person sees: the text without what React hid. */
function visibleText(node: Node): string {
  if (node instanceof HTMLElement && node.style.display === "none") return "";
  if (node.nodeType === Node.TEXT_NODE) return node.nodeValue ?? "";
  return Array.from(node.childNodes, visibleText).join(" ");
}

// "nothing" is the control: a round without any action must never end as stuck.
const ACTIONS = ["nothing", "suspend", "suspend in a transition", "refresh", "refresh in a transition", "hide and show"] as const;
type Action = (typeof ACTIONS)[number];

let next = 0;

type Ending = "ok" | "late" | "stuck";

async function round(strict: boolean, actions: Action[]): Promise<{ ending: Ending; signature: string; trace: string[] }> {
  const began = performance.now();
  const trace: string[] = [];
  const say = (text: string) => trace.push(`${Math.round(performance.now() - began)} ${text}`);
  next += 1;
  const listingId = `L${next}`;
  const box = document.createElement("div");
  document.body.append(box);
  const root = createRoot(box, { onUncaughtError: () => undefined, onRecoverableError: () => undefined });
  const controls = {} as Controls;
  const lateOf = () => (Math.random() < 0.5 ? 0 : Math.random() * 15);
  const node = pageNode(listingId, lateOf());
  const tree = (
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Ho_Chi_Minh">
      <Harness first={{ rsc: node, first: node }} controls={controls} />
    </NextIntlClientProvider>
  );
  root.render(strict ? <StrictMode>{tree}</StrictMode> : tree);
  while (!controls.gate) await wait(1);
  for (const action of actions) {
    await upTo(action === "nothing" ? 1 : 35);
    if (action === "nothing") continue;
    say(`${action}; reads ${JSON.stringify(reads.get(listingId) ?? {})}`);
    const run = action.endsWith("transition") ? startTransition : (change: () => void) => change();
    if (action.startsWith("suspend")) {
      const gate = upTo(20);
      run(() => controls.gate(gate));
      if (Math.random() < 0.5) await gate;
    } else if (action.startsWith("refresh")) {
      const late = lateOf();
      const fresh = pageNode(listingId, lateOf());
      const rsc = late === 0 ? fresh : wait(late).then(() => fresh);
      run(() => controls.data({ rsc, first: Math.random() < 0.5 ? rsc : fresh }));
    } else {
      controls.mode("hidden");
      await upTo(20);
      controls.mode("visible");
    }
  }
  const state = () => {
    const text = visibleText(box);
    const lines = (text.match(/Loading /g) ?? []).length;
    const seen = reads.get(listingId) ?? {};
    const page = text.includes("Loading the listing") ? "the page loading" : text.includes(LISTING.code) ? `drawn, ${lines} sections loading` : "blank";
    const count = ["listing", "publication", "archive", "takedown-marks", "freshness", "revision", "terms-sources"].map((key) => `${key} ${seen[key] ?? 0}`);
    return { bad: lines > 0 || page === "blank", signature: `${page} | reads: ${count.join(", ")}` };
  };
  /** Every answer in, and neither a read nor a change for this long. React holds a reveal back for up to 300 ms. */
  const quiet = async (ms: number) => {
    let before = "";
    let since = performance.now();
    while (performance.now() - since < ms || (waiting.get(listingId) ?? 0) > 0) {
      await wait(50);
      const now = state().signature;
      if (now === before) continue;
      say(now);
      before = now;
      since = performance.now();
    }
  };
  await quiet(1_500);
  const { bad, signature } = state();
  let ending: Ending = "ok";
  if (bad) {
    await quiet(3_000);
    ending = state().bad ? "stuck" : "late";
  }
  root.unmount();
  box.remove();
  reads.delete(listingId);
  waiting.delete(listingId);
  return { ending, signature, trace };
}

for (const strict of [true, false]) {
  it(`random hides, strict=${strict}, react ${version}`, { timeout: 240_000 }, async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
    const until = Date.now() + (strict ? 130_000 : 60_000);
    const totals = new Map<string, Record<Ending, number>>();
    const traces: string[] = [];
    const signatures = new Map<string, number>();
    const lane = async () => {
      while (Date.now() < until) {
        const pick = () => ACTIONS[Math.floor(Math.random() * ACTIONS.length)] as Action;
        // Half of the rounds with one action, so that each stands alone in the tally.
        const actions = Math.random() < 0.5 ? [pick()] : [pick(), pick()];
        const { ending, signature, trace } = await round(strict, actions);
        const kind = [...new Set(actions.filter((action) => action !== "nothing"))].sort().join(" + ") || "nothing";
        const total = totals.get(kind) ?? { ok: 0, late: 0, stuck: 0 };
        total[ending] += 1;
        totals.set(kind, total);
        if (ending !== "stuck") continue;
        const line = `${kind} -> ${signature}`;
        signatures.set(line, (signatures.get(line) ?? 0) + 1);
        if (signatures.get(line) === 1 && traces.length < 14) traces.push(`  * ${kind}\n      ${trace.join("\n      ")}`);
      }
    };
    await Promise.all(Array.from({ length: 32 }, lane));
    const kinds = [...totals].sort().map(([kind, { ok, late, stuck }]) => `  ${kind}: stuck ${stuck}, late ${late}, ok ${ok}`);
    const top = [...signatures].sort((x, y) => y[1] - x[1]).slice(0, 30).map(([line, times]) => `  ${times} x ${line}`);
    console.log(`PROBE strict=${strict}\n${kinds.join("\n")}\nPROBE stuck ones\n${top.join("\n")}\nPROBE traces\n${traces.join("\n")}\nPROBE end`);
  });
}
