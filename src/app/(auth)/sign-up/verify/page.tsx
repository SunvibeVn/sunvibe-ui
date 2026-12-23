import type { Metadata } from "next";
import { Suspense } from "react";
import { publicEnv } from "@/config/public-env";
import { AuthHeader, FormSkeleton, SignUpClosedNotice, SignUpVerifySection } from "@/features/auth";

export const metadata: Metadata = { title: publicEnv.signUpOpen ? "Enter your code" : "Sign-up isn't open yet" };

export default function SignUpVerifyPage() {
  if (!publicEnv.signUpOpen) return <SignUpClosedNotice />;
  return (
    <>
      <AuthHeader title="Enter your code" centered />
      <Suspense fallback={<FormSkeleton fields={1} />}>
        <SignUpVerifySection />
      </Suspense>
    </>
  );
}
