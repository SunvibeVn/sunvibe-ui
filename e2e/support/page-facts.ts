// What a page can say about itself after a test has failed (SV-532): which element carries a loading mark, whether it is on
// screen, what React does above it, and whether something held the page. The lines are read outside this machine, so they
// hold no text of the page: no label, id, title, form value, storage, cookie or query. `readPageFacts` picks what it reads
// by name, and every word that comes from the page passes `word` below before it is written.

type Parent = { tag: string; role: string | null; classes: string[] };
type ReactStep = { name: string | null; kind: "component" | "Suspense" | "Activity"; state: string[] };
type Mark = Parent & {
  busy: boolean;
  onScreen: boolean;
  display: string;
  visibility: string;
  opacity: string;
  box: number[];
  hiddenBy: { what: string; above: number }[];
  parents: Parent[];
  /** From the element up to the root; null when the element is in no React tree. */
  react: ReactStep[] | null;
};
export type PageFacts = {
  shown: string;
  ready: string;
  ageMs: number;
  mains: number;
  /** Streamed content of the server: boundaries that still wait for theirs, and pieces that came and were not placed. */
  streamWaits: number;
  streamUnplaced: number;
  /** The longest times the page could answer nobody, and what ran then. */
  held: { ms: number; endedAgoMs: number; by: { kind: string; name: string; ms: number }[] }[];
  requests: number;
  lastRequestEndedAgoMs: number | null;
  roots: { pending: number; suspended: number; pinged: number; scheduled: boolean; heldBack: boolean }[];
  marksFound: number;
  marks: Mark[];
};

/** Runs in the page (`page.evaluate`): it can use nothing of this file but itself. */
export function readPageFacts(): PageFacts {
  const MARKS = '[aria-busy="true"], [role="status"], [role="progressbar"]';
  const MOST_MARKS = 12;
  const HELD_MS = 200;
  type Fiber = {
    tag: number;
    type: unknown;
    stateNode: unknown;
    child: Fiber | null;
    sibling: Fiber | null;
    memoizedState: { dehydrated?: { data?: string } | null } | null;
    memoizedProps: Record<string, unknown> | null;
    lanes: number;
  };
  type Root = {
    current: Fiber;
    pendingLanes: number;
    suspendedLanes: number;
    pingedLanes: number;
    callbackNode: unknown;
    timeoutHandle: unknown;
    cancelPendingCommit: unknown;
  };

  const now = performance.now();
  const parent = (element: Element) => ({
    tag: element.tagName.toLowerCase(),
    role: element.getAttribute("role"),
    classes: [...element.classList],
  });

  const hiddenBy = (element: Element) => {
    const reasons: { what: string; above: number }[] = [];
    let above = 0;
    for (let at: Element | null = element; at; at = at.parentElement, above += 1) {
      const style = getComputedStyle(at);
      if (style.display === "none") reasons.push({ what: "display none", above });
      if (style.contentVisibility === "hidden") reasons.push({ what: "content-visibility hidden", above });
      for (const name of ["hidden", "inert"]) if (at.hasAttribute(name)) reasons.push({ what: name, above });
      if (at.getAttribute("aria-hidden") === "true") reasons.push({ what: "aria-hidden", above });
    }
    return reasons;
  };

  // React keeps its tree under a key of the element a root was made on: the document for a Next page.
  const rootOf = (node: Node): Root | null => {
    const key = Object.keys(node).find((name) => name.startsWith("__reactContainer$"));
    const fiber = key === undefined ? null : (node as unknown as Record<string, { stateNode?: Root } | null>)[key];
    return fiber?.stateNode?.current ? fiber.stateNode : null;
  };

  const found = [...document.querySelectorAll(MARKS)];
  const onScreen = (element: Element) => {
    const box = element.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && getComputedStyle(element).visibility === "visible" && (element.checkVisibility?.() ?? true);
  };
  const elements = [...found].sort((a, b) => Number(onScreen(b)) - Number(onScreen(a))).slice(0, MOST_MARKS);

  const roots = new Set<Root>();
  for (const element of [document.documentElement, ...elements]) {
    for (let node: Node | null = element; node; node = node.parentNode) {
      const root = rootOf(node);
      if (root) roots.add(root);
    }
  }

  // Numbers of React's `ReactWorkTags`. A function, class, memo or forwardRef component is one with a type of its own.
  const [SUSPENSE, OFFSCREEN, ACTIVITY] = [13, 22, 31];
  const COMPONENTS = [0, 1, 11, 14, 15];
  const ELEMENTS = [5, 26, 27];
  const nameOf = (type: unknown): string | null => {
    const at = type as { displayName?: unknown; name?: unknown; render?: unknown; type?: unknown } | null;
    if (typeof at?.displayName === "string") return at.displayName;
    if (typeof at === "function") return String((at as { name: string }).name) || null;
    return at?.render || at?.type ? nameOf(at.render ?? at.type) : null;
  };
  const steps = (path: Fiber[]) => {
    const list: { name: string | null; kind: "component" | "Suspense" | "Activity"; state: string[] }[] = [];
    path.forEach((fiber, index) => {
      const below = path[index + 1];
      const waiting = fiber.lanes === 0 ? [] : ["an update waits"];
      if (fiber.tag === SUSPENSE) {
        // Its content is an Offscreen child; a fallback is the child beside it.
        const place = below?.tag === OFFSCREEN ? "content" : "this is its fallback";
        const piece = fiber.memoizedState?.dehydrated;
        const state = piece
          ? [piece.data === "$?" ? "waits for the server" : "not hydrated"]
          : [place, ...(place === "content" && fiber.memoizedState !== null ? ["hidden behind its fallback"] : [])];
        list.push({ name: null, kind: "Suspense", state: [...state, ...waiting] });
      } else if (fiber.tag === ACTIVITY) {
        const hidden = below?.tag === OFFSCREEN && below.memoizedState !== null;
        list.push({ name: null, kind: "Activity", state: [hidden ? "hidden" : "shown", ...waiting] });
      } else if (COMPONENTS.includes(fiber.tag)) {
        const on = ["pending", "busy", "loading", "running"].filter((name) => fiber.memoizedProps?.[name] === true);
        list.push({ name: nameOf(fiber.type), kind: "component", state: [...on, ...waiting] });
      }
    });
    return list.reverse();
  };

  // Down from the current tree: the fiber an element points at may be the one of the last render or the one before.
  const paths = new Map<unknown, ReturnType<typeof steps>>();
  for (const root of roots) {
    const path: Fiber[] = [root.current];
    let fiber: Fiber | null = root.current.child;
    while (fiber) {
      path.push(fiber);
      if (ELEMENTS.includes(fiber.tag) && elements.includes(fiber.stateNode as Element)) paths.set(fiber.stateNode, steps(path));
      if (fiber.child) {
        fiber = fiber.child;
        continue;
      }
      let next: Fiber | null = null;
      while (path.length > 1 && next === null) next = path.pop()?.sibling ?? null;
      fiber = next;
    }
  }

  // The browser keeps these from the start of the page, whether or not somebody listened.
  const kept = (type: string): PerformanceEntry[] => {
    if (typeof PerformanceObserver === "undefined" || !PerformanceObserver.supportedEntryTypes.includes(type)) return [];
    const observer = new PerformanceObserver(() => undefined);
    observer.observe({ type, buffered: true });
    const entries = observer.takeRecords();
    observer.disconnect();
    return entries;
  };
  type Script = PerformanceEntry & { invokerType?: string; sourceFunctionName?: string };
  const frames = kept("long-animation-frame") as (PerformanceEntry & { scripts?: Script[] })[];
  const held = kept("longtask")
    .filter((task) => task.duration >= HELD_MS)
    .sort((a, b) => b.duration - a.duration)
    .slice(0, 5)
    .map((task) => ({
      ms: task.duration,
      endedAgoMs: now - task.startTime - task.duration,
      by: frames
        .flatMap((frame) => frame.scripts ?? [])
        .filter((script) => script.startTime < task.startTime + task.duration && script.startTime + script.duration > task.startTime)
        .sort((a, b) => b.duration - a.duration)
        .slice(0, 3)
        .map((script) => ({ kind: script.invokerType ?? "", name: script.sourceFunctionName ?? "", ms: script.duration })),
    }));

  let streamWaits = 0;
  const comments = document.createTreeWalker(document, NodeFilter.SHOW_COMMENT);
  while (comments.nextNode()) if (["$?", "$~"].includes((comments.currentNode as Comment).data)) streamWaits += 1;
  const requests = typeof performance.getEntriesByType === "function" ? (performance.getEntriesByType("resource") as PerformanceResourceTiming[]) : [];
  const lastEnd = Math.max(...requests.map((entry) => entry.responseEnd));

  return {
    shown: document.visibilityState,
    ready: document.readyState,
    ageMs: now,
    mains: document.querySelectorAll("main").length,
    streamWaits,
    streamUnplaced: document.querySelectorAll('div[hidden][id^="S:"]').length,
    held,
    requests: requests.length,
    lastRequestEndedAgoMs: requests.length === 0 ? null : now - lastEnd,
    roots: [...roots].map((root) => ({
      pending: root.pendingLanes,
      suspended: root.suspendedLanes,
      pinged: root.pingedLanes,
      scheduled: root.callbackNode !== null,
      heldBack: root.timeoutHandle !== -1 || root.cancelPendingCommit !== null,
    })),
    marksFound: found.length,
    marks: elements.map((element) => {
      const box = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      const parents: ReturnType<typeof parent>[] = [];
      for (let at = element.parentElement; at && at !== document.documentElement; at = at.parentElement) parents.push(parent(at));
      return {
        ...parent(element),
        busy: element.getAttribute("aria-busy") === "true",
        onScreen: onScreen(element),
        display: style.display,
        visibility: style.visibility,
        opacity: style.opacity,
        box: [box.x, box.y, box.width, box.height],
        hiddenBy: hiddenBy(element),
        parents,
        react: paths.get(element) ?? null,
      };
    }),
  };
}

const TAG = /^[a-z][a-z0-9-]{0,30}$/;
const LOWER = /^[a-z][a-z -]{0,30}$/;
/** The name of a component or a function in the code. */
const NAME = /^[A-Za-z_$][\w$.]{0,60}$/;
/** One class of Tailwind or of our own. */
const CLASS = /^[!\-@\w][\w\-:./%#()[\],&>*=+!]{0,80}$/;
const NUMBER = /^[\d.]{1,6}$/;

/** A word of the page if it is one of the expected kind, else "?". A long run of digits is a phone number or an id. */
function word(value: unknown, kind: RegExp): string {
  return typeof value === "string" && kind.test(value) && !/\d{6}/.test(value) ? value : "?";
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const yesNo = (value: boolean) => (value ? "yes" : "no");
const element = ({ tag, role }: Parent) => `${word(tag, TAG)}${role === null ? "" : ` role=${word(role, LOWER)}`}`;
const classes = (list: string[]) => list.map((name) => word(name, CLASS));

const MOST_COMPONENTS = 12;

/** The components beside the mark, then only the boundaries, each with the component that holds it. */
function reactLine(steps: ReactStep[]): string {
  const near = steps.filter((step, index) => index < MOST_COMPONENTS || step.kind !== "component" || steps[index - 1]?.kind !== "component");
  return near
    .map(({ name, kind, state }) => {
      const label = kind === "component" ? word(name, NAME) : kind;
      return state.length === 0 ? label : `${label} (${state.join(", ")})`;
    })
    .join(" < ");
}

function describeMark(mark: Mark, index: number, all: number): string[] {
  const parents = mark.parents.map((at) => [element(at), ...classes(at.classes.slice(0, 4))].join("."));
  const hidden = mark.hiddenBy.map(({ what, above }) => `${what} on ${above === 0 ? "itself" : `the parent ${above} above`}`);
  return [
    `  mark ${index + 1} of ${all}: ${element(mark)}${mark.busy ? " aria-busy" : ""}, class ${classes(mark.classes).join(" ") || "none"}`,
    `    ${mark.onScreen ? "on screen" : "not on screen"}: display ${word(mark.display, LOWER)}, visibility ${word(mark.visibility, LOWER)}, ` +
      `opacity ${word(mark.opacity, NUMBER)}, box ${mark.box.map(Math.round).join(" ")}`,
    ...(hidden.length === 0 ? [] : [`    hidden by: ${hidden.join("; ")}`]),
    `    parents: ${parents.join(" < ")}`,
    `    React: ${mark.react === null ? "this element is in no React tree" : reactLine(mark.react)}`,
  ];
}

/** The lines of one page. */
export function describePage(facts: PageFacts): string[] {
  const held = facts.held.map(({ ms, endedAgoMs, by }) => {
    const scripts = by.map((script) => `${word(script.kind, LOWER)} ${script.name === "" ? "without a name" : word(script.name, NAME)} ${seconds(script.ms)}`);
    return `  the page was held for ${seconds(ms)}, until ${seconds(endedAgoMs)} ago; scripts: ${scripts.join(", ") || "none"}`;
  });
  const last = facts.lastRequestEndedAgoMs;
  return [
    `  page: ${word(facts.shown, LOWER)}, ${word(facts.ready, LOWER)}, ${seconds(facts.ageMs)} old, ${facts.mains} main, ` +
      `streamed content: ${facts.streamWaits} awaited, ${facts.streamUnplaced} not placed; ` +
      `${facts.requests} requests${last === null ? "" : `, the last ended ${seconds(last)} ago`}`,
    ...(held.length === 0 ? ["  the page was never held for long"] : held),
    ...facts.roots.map(
      (root) =>
        `  React root: lanes pending ${root.pending}, suspended ${root.suspended}, pinged ${root.pinged}; ` +
        `work scheduled: ${yesNo(root.scheduled)}; a finished render held back: ${yesNo(root.heldBack)}`,
    ),
    ...(facts.marks.length === 0 ? ["  no loading mark on the page now"] : facts.marks.flatMap((mark, index) => describeMark(mark, index, facts.marksFound))),
  ];
}

/** The words of the routes of src/app. Anything else in an address can be a code, an id or a place. */
const ROUTE_WORDS = new Set(
  (
    "account agreements brokerage-agreements details email for-sale forgot-password inventory-cases inventory-intake list-with-us " +
    "listings login long-term owner-leads phone properties property-confirmations reconfirmations rentals reset-password reviews " +
    "settings short-term sign-up surveys territories trust-policy verify verify-phone workspace"
  ).split(" "),
);

/** The path of an address of the app with only the words of the routes, and nothing of its query or fragment. */
export function pathOf(address: string): string {
  if (!/^https?:/.test(address)) return "another address";
  const parts = new URL(address).pathname.split("/").filter(Boolean);
  return `/${parts.map((part) => (ROUTE_WORDS.has(part) ? part : "?")).join("/")}`;
}
