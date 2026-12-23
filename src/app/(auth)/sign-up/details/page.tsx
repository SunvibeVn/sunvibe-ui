import type { Metadata } from "next";
import { Suspense } from "react";
import { publicEnv } from "@/config/public-env";
import { AuthHeader, FormSkeleton, SignUpClosedNotice, SignUpDetailsSection } from "@/features/auth";

export const metadata: Metadata = { title: publicEnv.signUpOpen ? "Complete your account" : "Sign-up isn't open yet" };

export default function SignUpDetailsPage() {
  if (!publicEnv.signUpOpen) return <SignUpClosedNotice />;
  return (
    <>
      <AuthHeader title="Complete your account" centered />
      <Suspense fallback={<FormSkeleton fields={3} />}>
        <SignUpDetailsSection />
      </Suspense>
    </>
  );
}
