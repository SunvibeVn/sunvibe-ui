import type { ListingDetailTranslate } from "@/features/listing-detail";

import type { AppliedSearch } from "../lib/search-page-flow";
import type { ListingSearchTranslate } from "../types";

import { SearchChipList } from "./search-chip-list";

/**
 * The page with no card, under "0 tin" and the order form (listing-search E07-S8 spec 3.4; BR-9, US-8 AC-1, AC-2, E-3):
 * with filters, "Không có tin nào khớp bộ lọc của bạn." with the chips and "Xóa mọi bộ lọc"; without, "Hiện chưa có tin
 * cho thuê nào trên 43space." alone. No suggestion and no loosened filter.
 */
export function SearchEmptyNotice({
  filtered,
  applied,
  s,
  t,
}: {
  filtered: boolean;
  applied: AppliedSearch;
  s: ListingSearchTranslate;
  t: ListingDetailTranslate;
}) {
  if (!filtered) return <p className="py-[26px] text-body text-ink-muted">{s("search.emptyAll")}</p>;
  return (
    <div className="py-[26px]">
      <p className="text-body text-ink-muted">{s("search.empty")}</p>
      <div className="mt-4">
        <SearchChipList applied={applied} s={s} t={t} />
      </div>
    </div>
  );
}
