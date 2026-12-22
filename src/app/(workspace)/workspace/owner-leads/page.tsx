import type { Metadata } from "next";
import { SessionOutageNotice } from "@/features/auth/client";
import { LeadListView } from "@/features/owner-leads";

// The title is generic: no owner data or staff name in titles (BR-2).
export const metadata: Metadata = {
  title: "Supply Leads",
};

// The workspace shell renders this page only once the browser has the session: no instant navigation to validate.
export const instant = false;

export default function OwnerLeadsPage() {
  return (
    <>
      {/* The list also reads by itself when the tab is shown again: without an answer to that, it stays (SV-200). */}
      <SessionOutageNotice className="sticky top-16 z-[35] mb-4 md:top-20" />
      <LeadListView />
    </>
  );
}
