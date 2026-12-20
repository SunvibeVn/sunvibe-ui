import Link from "next/link";

import { CONFIRMATIONS_PATH } from "../lib/intake-routes";

/** The card of the `/account` overview. English literals like the other `/account` blocks (FC-6). */
export function ConfirmationsAccountCard() {
  return (
    <section className="rounded-card border border-line bg-surface p-6 shadow-sm sm:p-8">
      <h2 className="text-base font-semibold text-ink">Property confirmations</h2>
      <p className="mt-1 text-sm text-ink-muted">Confirm that a property is yours when Sunvibe staff ask you to.</p>
      <Link href={CONFIRMATIONS_PATH} prefetch={false} className="mt-3 inline-flex text-sm font-semibold text-link underline underline-offset-2 hover:decoration-2">
        Open your requests
      </Link>
    </section>
  );
}
