import Link from "next/link";

export type TabItem = {
  href: string;
  label: string;
  current: boolean;
};

type TabsProps = {
  items: TabItem[];
  /** Accessible name of the navigation landmark. */
  label: string;
  /**
   * `workspace` keeps the owner's violet current tab of the staff workspace (owner 2026-10-22, decision 4; BR-14
   * DSF-D19); `standard` is the 43Space look of every other page. A Tabs in a folder of workspace screens states it.
   */
  variant?: "standard" | "workspace";
};

const CURRENT = {
  standard: "border-brand text-brand",
  workspace: "border-violet-600 text-violet-700",
};

// One set or the other: the current item does not change on hover, and its underline is never hidden by another class.
const OTHER = "border-transparent text-ink-muted hover:border-line-strong hover:text-ink";

export function Tabs({ items, label, variant = "standard" }: TabsProps) {
  return (
    <nav aria-label={label}>
      <ul className="-mb-px flex gap-1 overflow-x-auto border-b border-line">
        {items.map((item) => (
          <li key={item.href} className="shrink-0">
            <Link
              href={item.href}
              prefetch={false}
              aria-current={item.current ? "page" : undefined}
              className={`block border-b-2 px-4 py-2.5 text-small font-semibold transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus ${
                item.current ? CURRENT[variant] : OTHER
              }`}
            >
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
