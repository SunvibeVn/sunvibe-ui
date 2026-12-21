import { notFound } from "next/navigation";

// /rentals/short-term (listing-search E07-S8 spec 3.1; BR-1): no short-term listing is shown in this slice, so the
// route always answers the not-found answer of /rentals.
export default function ShortTermPage(): never {
  notFound();
}
