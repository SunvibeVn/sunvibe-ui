import type { Metadata } from "next";
import { Suspense } from "react";
import { ListingListView } from "@/features/listing-publish";

// The title is generic: never a listing code, an address or a name.
export const metadata: Metadata = {
  title: "Listings",
};

// The workspace shell renders this page only once the browser has the session: no instant navigation to validate.
export const instant = false;

// The list reads its filters from the address (`useSearchParams`), which needs a Suspense boundary.
export default function ListingsPage() {
  return (
    <Suspense>
      <ListingListView />
    </Suspense>
  );
}
