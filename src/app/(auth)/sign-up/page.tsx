import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { publicEnv } from "@/config/public-env";
import { AUTH_ROUTES, AuthHeader, AuthNotice, parsePhoneMode, SignUpClosedNotice, SignUpEmailForm } from "@/features/auth";

export const metadata: Metadata = { title: publicEnv.signUpOpen ? "Create an account" : "Sign-up isn't open yet" };

// Written out literally so Next inlines the value at build time.
const mode = parsePhoneMode(process.env.NEXT_PUBLIC_AUTH_PHONE_MODE);

export default function SignUpPage({ searchParams }: PageProps<"/sign-up">) {
  if (!publicEnv.signUpOpen) return <SignUpClosedNotice />;
  return (
    <>
      <AuthHeader title="Sign Up" centered />
      <div className="space-y-5">
        <Suspense fallback={null}>
          <AuthNotice searchParams={searchParams} />
        </Suspense>
        <SignUpEmailForm />
      </div>
      {mode === "on" && (
        <p className="mt-6 text-center text-sm text-ink-muted">
          <Link href={AUTH_ROUTES.signUpPhone} className="font-semibold text-link underline underline-offset-2 hover:decoration-2">
            Sign up with your phone number
          </Link>
        </p>
      )}
      <p className="mt-6 text-center text-sm text-ink-muted">
        Already have an account?{" "}
        <Link href={AUTH_ROUTES.login} className="font-semibold text-link underline underline-offset-2 hover:decoration-2">
          Log in
        </Link>
      </p>
    </>
  );
}
