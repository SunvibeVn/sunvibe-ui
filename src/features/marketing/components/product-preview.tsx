import { SparkleIcon } from "@/components/icons";
import { Card } from "@/components/ui/card";
import { previewListing, previewMatches } from "../data/content";

/** The illustrative card of the home page (DSF-D12): every text stays; its "live" dot is never the success colour (BR-9). */
export function ProductPreview() {
  return (
    <div className="relative mx-auto w-full max-w-md lg:max-w-none">
      <Card raised>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex h-2.5 w-2.5 rounded-pill bg-brand" />
            <span className="text-small font-medium text-ink">
              Sunvibe AI is matching
            </span>
          </div>
          <span className="rounded-pill bg-surface-muted px-2.5 py-1 text-caption font-medium text-ink-muted">
            Live
          </span>
        </div>

        <div className="mt-5 rounded-card border border-line bg-surface-muted p-4">
          <p className="text-caption font-medium uppercase tracking-wider text-ink-muted">
            Listing
          </p>
          <p className="mt-1 font-semibold text-ink">
            {previewListing.title}
          </p>
          <p className="mt-0.5 text-small text-ink-muted">
            {previewListing.details}
          </p>
        </div>

        <ul className="mt-4 space-y-3">
          {previewMatches.map((tenant) => (
            <li
              key={tenant.name}
              className="flex items-center justify-between gap-3 rounded-card border border-line p-3"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-pill bg-brand-tint text-small font-semibold text-brand">
                  {tenant.name[0]}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-small font-medium text-ink">
                    {tenant.name}
                  </p>
                  <p className="truncate text-caption text-ink-muted">
                    {tenant.note}
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-pill bg-brand-tint px-2.5 py-1 text-caption font-semibold text-brand">
                {tenant.score}% match
              </span>
            </li>
          ))}
        </ul>

        <div className="mt-4 flex items-start gap-3 rounded-card bg-brand p-4 text-small text-ink-inverse">
          <SparkleIcon size={18} className="mt-0.5 shrink-0 text-ink-inverse-muted" />
          <p>
            Viewing scheduled with Linh for Sat, 10:00 AM. Lease draft and
            background check started automatically.
          </p>
        </div>
      </Card>
    </div>
  );
}
