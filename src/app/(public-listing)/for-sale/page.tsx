import { notFound } from "next/navigation";

// /for-sale (listing-search E07-S8 spec 3.1; BR-1): no sale listing is shown in this slice, so the route always answers
// its not-found answer.
export default function ForSalePage(): never {
  notFound();
}
