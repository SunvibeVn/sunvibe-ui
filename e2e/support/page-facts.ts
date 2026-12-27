// What a page can say about itself after a test has failed (SV-532): which element carries a loading mark, whether it is on
// screen, what React does above it, and whether something held the page. The lines are quoted outside this machine, so they
// hold no text of the page: no label, id, title, form value, storage, cookie or query. `readPageFacts` picks what it reads
// by name. What is left are numbers, the fixed phrases of this file, and words that the code gave to an element, a
// component or a function; each of those words passes `word` below, which knows its kind and not who wrote it.

type Parent = { tag: string; role: string | null; classes: string[] };
type StepState =
  | "content"
  | "hidden behind its fallback"
  | "this is its fallback"
  | "waits for the server"
  | "the server gave it up"
  | "not hydrated"
  | "shown"
  | "hidden"
  | "an update waits"
  | FlagProp;
type FlagProp = "pending" | "busy" | "loading" | "running";
type ReactStep = { name: string | null; kind: "component" | "Suspense" | "Activity"; state: StepState[] };
type HiddenBy = { what: "display none" | "content-visibility hidden" | "hidden" | "inert" | "aria-hidden"; above: number };
type Mark = Parent & {
  busy: boolean;
  onScreen: boolean;
  display: string;
  visibility: string;
  opacity: string;
  box: number[];
  hiddenBy: HiddenBy[];
  parents: Parent[];
  /** From the element up to the root; null when the element is in no React tree. */
  react: ReactStep[] | null;
  /** HTML of the server inside a boundary that React has not hydrated: the first step is that boundary. */
  serverHtml: boolean;
};
type RootState = { pending: number; suspended: number; pinged: number; scheduled: boolean; heldBack: boolean };
type Page = {
  shown: string;
  ready: string;
  ageMs: number;
  mains: number;
  /** Streamed content of the server: boundaries that still wait for theirs, and pieces that came and were not placed. */
  streamWaits: number;
  streamUnplaced: number;
};
type Times = {
  /** The longest times the page could answer nobody, and what ran then. */
  held: { ms: number; endedAgoMs: number; by: { kind: string; name: string; ms: number }[] }[];
  heldUnknown: number;
  requests: number;
  requestsUnknown: number;
  lastRequestEndedAgoMs: number | null;
};
/** A part that could not be read is null: the others are still written. */
export type PageFacts = { page: Page | null; roots: RootState[] | null; marks: { found: number; list: Mark[] } | null; times: Times | null };

/** Runs in the page (`page.evaluate`): it can use nothing of this file but itself and its types. */
export async function readPageFacts(): Promise<PageFacts> {
  const MARKS = '[aria-busy="true"], [role="status"], [role="progressbar"]';
  const MOST_MARKS = 12;
  const HELD_MS = 200;
  type Fiber = {
    tag: number;
    type: unknown;
    stateNode: unknown;
    child: Fiber | null;
    sibling: Fiber | null;
    memoizedState: { dehydrated?: Comment | null } | null;
    memoizedProps: Record<string, unknown> | null;
    lanes: number;
  };
  type FiberRoot = {
    current: Fiber;
    pendingLanes: number;
    suspendedLanes: number;
    pingedLanes: number;
    callbackNode: unknown;
    timeoutHandle: unknown;
    cancelPendingCommit: unknown;
  };

  const now = performance.now();
  const part = <T>(read: () => T): T | null => {
    try {
      return read();
    } catch {
      return null;
    }
  };

  // The comments React writes into the HTML around a boundary: `$` complete, `$?` and `$~` its content is still to come,
  // `$!` the server gave it up, `&` an Activity; `/$` and `/&` close them.
  const OPENS = ["$", "$?", "$~", "$!", "&"];
  const CLOSES = ["/$", "/&"];

  const readPage = (): Page => {
    let streamWaits = 0;
    const comments = document.createTreeWalker(document, NodeFilter.SHOW_COMMENT);
    while (comments.nextNode()) if (["$?", "$~"].includes((comments.currentNode as Comment).data)) streamWaits += 1;
    return {
      shown: document.visibilityState,
      ready: document.readyState,
      ageMs: now,
      mains: document.querySelectorAll("main").length,
      streamWaits,
      streamUnplaced: document.querySelectorAll('div[hidden][id^="S:"]').length,
    };
  };

  const onScreen = (element: Element): boolean => {
    const box = element.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && getComputedStyle(element).visibility === "visible" && (element.checkVisibility?.() ?? true);
  };
  const isBusy = (element: Element): boolean => element.getAttribute("aria-busy") === "true";
  /** What the suite waits for first: a visible `aria-busy`. A page also has quiet status lines. */
  const weight = (element: Element): number => Number(isBusy(element)) * 2 + Number(onScreen(element));

  // React keeps its tree under a key of the node a root was made on: the document for a Next page.
  const rootOf = (node: Node): FiberRoot | null => {
    const key = Object.keys(node).find((name) => name.startsWith("__reactContainer$"));
    const fiber = key === undefined ? null : (node as unknown as Record<string, { stateNode?: FiberRoot } | null>)[key];
    return fiber?.stateNode?.current ? fiber.stateNode : null;
  };
  const rootsAround = (elements: Element[]): Set<FiberRoot> => {
    const roots = new Set<FiberRoot>();
    for (const element of [document.documentElement, ...elements]) {
      for (let node: Node | null = element; node; node = node.parentNode) {
        const root = rootOf(node);
        if (root) roots.add(root);
      }
    }
    return roots;
  };

  // Numbers of React's `ReactWorkTags`. A memo component is left out (14): its own function stands right below it.
  const [SUSPENSE, OFFSCREEN, ACTIVITY] = [13, 22, 31];
  const COMPONENTS = [0, 1, 11, 15];
  const ELEMENTS = [5, 26, 27];
  const FLAGS: FlagProp[] = ["pending", "busy", "loading", "running"];
  const nameOf = (type: unknown): string | null => {
    const at = type as { displayName?: unknown; name?: unknown; render?: unknown; type?: unknown } | null;
    if (typeof at?.displayName === "string") return at.displayName;
    if (typeof at === "function") return String((at as { name: string }).name) || null;
    return at?.render || at?.type ? nameOf(at.render ?? at.type) : null;
  };
  const stateOfBoundary = (fiber: Fiber, below: Fiber | undefined): StepState[] => {
    const html = fiber.memoizedState?.dehydrated;
    if (html) return [html.data === "$?" || html.data === "$~" ? "waits for the server" : html.data === "$!" ? "the server gave it up" : "not hydrated"];
    // The content of a boundary is an Offscreen child; a fallback is the child beside it.
    const behind = below?.tag === OFFSCREEN && below.memoizedState !== null;
    if (fiber.tag === ACTIVITY) return [behind ? "hidden" : "shown"];
    if (below?.tag !== OFFSCREEN) return ["this is its fallback"];
    return behind ? ["content", "hidden behind its fallback"] : ["content"];
  };
  const steps = (path: Fiber[]): ReactStep[] =>
    path
      .flatMap((fiber, index): ReactStep[] => {
        const waiting: StepState[] = fiber.lanes === 0 ? [] : ["an update waits"];
        if (fiber.tag === SUSPENSE || fiber.tag === ACTIVITY) {
          return [{ name: null, kind: fiber.tag === SUSPENSE ? "Suspense" : "Activity", state: [...stateOfBoundary(fiber, path[index + 1]), ...waiting] }];
        }
        if (!COMPONENTS.includes(fiber.tag)) return [];
        return [{ name: nameOf(fiber.type), kind: "component", state: [...FLAGS.filter((flag) => fiber.memoizedProps?.[flag] === true), ...waiting] }];
      })
      .reverse();

  /** The steps above each element of `wanted`, and above the comment of each boundary that React has not hydrated. */
  const walk = (roots: Set<FiberRoot>, wanted: Element[]): Map<unknown, ReactStep[]> => {
    const found = new Map<unknown, ReactStep[]>();
    for (const root of roots) {
      // Down from the current tree: the fiber an element points at may be the one of the render before.
      const path: Fiber[] = [root.current];
      let fiber: Fiber | null = root.current.child;
      while (fiber) {
        path.push(fiber);
        if (ELEMENTS.includes(fiber.tag) && wanted.includes(fiber.stateNode as Element)) found.set(fiber.stateNode, steps(path));
        const html = fiber.tag === SUSPENSE || fiber.tag === ACTIVITY ? fiber.memoizedState?.dehydrated : null;
        if (html) found.set(html, steps(path));
        if (fiber.child) {
          fiber = fiber.child;
          continue;
        }
        let next: Fiber | null = null;
        while (path.length > 1 && next === null) next = path.pop()?.sibling ?? null;
        fiber = next;
      }
    }
    return found;
  };
  /** The steps of the nearest boundary around `element` that is still HTML of the server. */
  const aroundServerHtml = (element: Element, found: Map<unknown, ReactStep[]>): ReactStep[] | null => {
    for (let at: Node | null = element; at; at = at.parentNode) {
      let closed = 0;
      for (let before = at.previousSibling; before; before = before.previousSibling) {
        if (before.nodeType !== Node.COMMENT_NODE) continue;
        const { data } = before as Comment;
        if (CLOSES.includes(data)) closed += 1;
        else if (OPENS.includes(data) && closed > 0) closed -= 1;
        else if (OPENS.includes(data) && found.has(before)) return found.get(before) ?? null;
      }
    }
    return null;
  };

  const parentOf = (element: Element): Parent => ({
    tag: element.tagName.toLowerCase(),
    role: element.getAttribute("role"),
    classes: [...element.classList],
  });
  const hiddenBy = (element: Element): HiddenBy[] => {
    const reasons: HiddenBy[] = [];
    let above = 0;
    for (let at: Element | null = element; at; at = at.parentElement, above += 1) {
      const style = getComputedStyle(at);
      if (style.display === "none") reasons.push({ what: "display none", above });
      if (style.contentVisibility === "hidden") reasons.push({ what: "content-visibility hidden", above });
      if (at.hasAttribute("hidden")) reasons.push({ what: "hidden", above });
      if (at.hasAttribute("inert")) reasons.push({ what: "inert", above });
      if (at.getAttribute("aria-hidden") === "true") reasons.push({ what: "aria-hidden", above });
    }
    return reasons;
  };

  const all = [...document.querySelectorAll(MARKS)];
  const elements = part(() => [...all].sort((a, b) => weight(b) - weight(a)).slice(0, MOST_MARKS)) ?? all.slice(0, MOST_MARKS);
  const roots = part(() => rootsAround(elements));
  const found = part(() => walk(roots ?? new Set(), elements)) ?? new Map<unknown, ReactStep[]>();
  const readMark = (element: Element): Mark => {
    const box = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const parents: Parent[] = [];
    for (let at = element.parentElement; at && at !== document.documentElement; at = at.parentElement) parents.push(parentOf(at));
    const own = found.get(element);
    const html = own ? null : aroundServerHtml(element, found);
    return {
      ...parentOf(element),
      busy: isBusy(element),
      onScreen: onScreen(element),
      display: style.display,
      visibility: style.visibility,
      opacity: style.opacity,
      box: [box.x, box.y, box.width, box.height],
      hiddenBy: hiddenBy(element),
      parents,
      react: own ?? html,
      serverHtml: html !== null,
    };
  };

  const page = part(readPage);
  const marks = part(() => ({ found: all.length, list: elements.map(readMark) }));
  const rootStates = part(() =>
    [...(roots ?? [])].map((root) => ({
      pending: root.pendingLanes,
      suspended: root.suspendedLanes,
      pinged: root.pingedLanes,
      scheduled: root.callbackNode !== null,
      heldBack: root.timeoutHandle !== -1 || root.cancelPendingCommit !== null,
    })),
  );

  // Last, because this one waits: the browser writes a long task down when it ends, and its scripts after the next frame.
  await Promise.race([
    new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0))),
    new Promise((resolve) => setTimeout(resolve, 500)),
  ]);
  /** What the browser kept since the page began, and how many later entries it had no room for: its lists are short. */
  const kept = <T extends PerformanceEntry>(type: string) =>
    new Promise<{ entries: T[]; unknown: number }>((resolve) => {
      const entries: T[] = [];
      let unknown = 0;
      if (typeof PerformanceObserver === "undefined" || !PerformanceObserver.supportedEntryTypes.includes(type)) return resolve({ entries, unknown });
      const observer = new PerformanceObserver(((list: PerformanceObserverEntryList, _: unknown, options?: { droppedEntriesCount?: number }) => {
        entries.push(...(list.getEntries() as T[]));
        unknown += options?.droppedEntriesCount ?? 0;
      }) as PerformanceObserverCallback);
      observer.observe({ type, buffered: true });
      setTimeout(() => {
        observer.disconnect();
        resolve({ entries, unknown });
      }, 100);
    });
  type Script = PerformanceEntry & { invokerType?: string; sourceFunctionName?: string };
  const readTimes = async (): Promise<Times> => {
    const [tasks, frames, requests] = await Promise.all([
      kept("longtask"),
      kept<PerformanceEntry & { scripts?: Script[] }>("long-animation-frame"),
      kept<PerformanceResourceTiming>("resource"),
    ]);
    const end = (entry: PerformanceEntry) => entry.startTime + entry.duration;
    const scripts = frames.entries.flatMap((frame) => frame.scripts ?? []);
    return {
      held: tasks.entries
        .filter((task) => task.duration >= HELD_MS)
        .sort((a, b) => b.duration - a.duration)
        .slice(0, 5)
        .map((task) => ({
          ms: task.duration,
          endedAgoMs: now - end(task),
          by: scripts
            .filter((script) => script.startTime < end(task) && end(script) > task.startTime)
            .sort((a, b) => b.duration - a.duration)
            .slice(0, 3)
            .map((script) => ({ kind: script.invokerType ?? "", name: script.sourceFunctionName ?? "", ms: script.duration })),
        })),
      heldUnknown: tasks.unknown,
      requests: requests.entries.length,
      requestsUnknown: requests.unknown,
      lastRequestEndedAgoMs: requests.entries.length === 0 ? null : now - Math.max(...requests.entries.map((entry) => entry.responseEnd)),
    };
  };
  const times = await readTimes().catch(() => null);

  return { page, roots: rootStates, marks, times };
}

const TAG = /^[a-z][a-z0-9-]{0,30}$/;
/** A word of CSS or of the browser's own lists. */
const KEYWORD = /^[a-z][a-z-]{0,30}$/;
/** The name of a component or a function. It is one word of the code: made from data it could be a name, so none may be. */
const NAME = /^[A-Za-z_$][\w$.]{0,60}$/;
/** One class of Tailwind or of our own: small letters only, which the codes, ids and tokens of the app are not. */
const CLASS = /^[!\-@a-z][a-z0-9\-:./%#()[\],&>*=+!_]{0,80}$/;
const NUMBER = /^[\d.]{1,6}$/;
/** A phone number also with marks in it, the start of a UUID, or a run no word of ours is as long as. */
const NOT_A_WORD = /\d(?:[.-]?\d){5,}|[0-9a-f]{8}-[0-9a-f]{4}-/;
const TOO_LONG_A_RUN = /[a-z0-9]{20,}/;
const ROLES = new Set(
  (
    "alert alertdialog application article banner button cell checkbox columnheader combobox complementary contentinfo dialog document feed figure " +
    "form grid gridcell group heading img link list listbox listitem log main menu menubar menuitem meter navigation none note option presentation " +
    "progressbar radio radiogroup region row rowgroup rowheader search searchbox separator slider spinbutton status switch tab table tablist " +
    "tabpanel textbox timer toolbar tooltip tree treeitem"
  ).split(" "),
);

/** A word of the page if it is one of the expected kind, else "?". */
function word(value: unknown, kind: RegExp): string {
  return typeof value === "string" && kind.test(value) && !NOT_A_WORD.test(value) ? value : "?";
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const yesNo = (value: boolean) => (value ? "yes" : "no");
const element = ({ tag, role }: Parent) => `${word(tag, TAG)}${role === null ? "" : ` role=${ROLES.has(role) ? role : "?"}`}`;
const classes = (list: string[]) => list.map((name) => (TOO_LONG_A_RUN.test(name) ? "?" : word(name, CLASS)));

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
  const react = mark.react === null ? "this element is in no React tree" : `${mark.serverHtml ? "HTML of the server in " : ""}${reactLine(mark.react)}`;
  return [
    `  mark ${index + 1} of ${all}: ${element(mark)}${mark.busy ? " aria-busy" : ""}, class ${classes(mark.classes).join(" ") || "none"}`,
    `    ${mark.onScreen ? "on screen" : "not on screen"}: display ${word(mark.display, KEYWORD)}, visibility ${word(mark.visibility, KEYWORD)}, ` +
      `opacity ${word(mark.opacity, NUMBER)}, box ${mark.box.map(Math.round).join(" ")}`,
    ...(hidden.length === 0 ? [] : [`    hidden by: ${hidden.join("; ")}`]),
    `    parents: ${parents.join(" < ")}`,
    `    React: ${react}`,
  ];
}

function describeTimes(times: Times): string[] {
  const held = times.held.map(({ ms, endedAgoMs, by }) => {
    const scripts = by.map((script) => `${word(script.kind, KEYWORD)} ${script.name === "" ? "without a name" : word(script.name, NAME)} ${seconds(script.ms)}`);
    return `  the page was held for ${seconds(ms)}, until ${seconds(endedAgoMs)} ago; scripts: ${scripts.join(", ") || "not known"}`;
  });
  // A full list says nothing about what came later: "never held" would be a guess.
  const full = (list: string, unknown: number) => (unknown === 0 ? [] : [`  the browser's list of ${list} was full: the last ${unknown} are not known`]);
  const last = times.lastRequestEndedAgoMs;
  return [
    ...(held.length === 0 && times.heldUnknown === 0 ? ["  the page was never held for long"] : held),
    ...full("long tasks", times.heldUnknown),
    `  ${times.requests} finished requests${last === null ? "" : `, the last ended ${seconds(last)} ago`}`,
    ...full("requests", times.requestsUnknown),
  ];
}

/** The lines of one page. */
export function describePage({ page, roots, marks, times }: PageFacts): string[] {
  const unread = Object.entries({ page, React: roots, marks, times }).flatMap(([name, value]) => (value === null ? [name] : []));
  return [
    ...(page === null
      ? []
      : [
          `  page: ${word(page.shown, KEYWORD)}, ${word(page.ready, KEYWORD)}, ${seconds(page.ageMs)} old, ${page.mains} main, ` +
            `streamed content: ${page.streamWaits} awaited, ${page.streamUnplaced} not placed`,
        ]),
    ...(times === null ? [] : describeTimes(times)),
    ...(roots ?? []).map(
      (root) =>
        `  React root: lanes pending ${root.pending}, suspended ${root.suspended}, pinged ${root.pinged}; ` +
        `work scheduled: ${yesNo(root.scheduled)}; a finished render held back: ${yesNo(root.heldBack)}`,
    ),
    ...(marks === null ? [] : marks.found === 0 ? ["  no loading mark on the page now"] : marks.list.flatMap((mark, index) => describeMark(mark, index, marks.found))),
    ...(unread.length === 0 ? [] : [`  could not be read: ${unread.join(", ")}`]),
  ];
}

/** The words of the routes of src/app. Anything else in an address can be a code, an id or a place. */
export const ROUTE_WORDS: ReadonlySet<string> = new Set(
  (
    "account brokerage-agreements details email for-sale forgot-password inventory-cases inventory-intake list-with-us listings login " +
    "long-term owner-leads phone properties property-confirmations reconfirmations rentals reset-password review reviews revisions settings " +
    "short-term sign-up survey-checklists surveys territories trust-policy verify verify-phone workspace"
  ).split(" "),
);

/** The path of an address of the app with only the words of the routes, and nothing of its query or fragment. */
export function pathOf(address: string): string {
  if (!/^https?:/.test(address)) return "another address";
  const parts = new URL(address).pathname.split("/").filter(Boolean);
  return `/${parts.map((part) => (ROUTE_WORDS.has(part) ? part : "?")).join("/")}`;
}
