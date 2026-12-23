import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { publicEnv } from "@/config/public-env";
import {
  AUTH_ROUTES,
  AuthHeader,
  AuthNotice,
  parsePhoneMode,
  phoneRouteAccess,
  SignUpClosedNotice,
} from "@/features/auth";
import { SignUpPhoneForm } from "@/features/auth/phone";

// Written out literally so Next inlines the value at build time.
const mode = parsePhoneMode(process.env.NEXT_PUBLIC_AUTH_PHONE_MODE);
const closed = phoneRouteAccess("sign-up", mode) !== "show";

export async function generateMetadata(): Promise<Metadata> {
  // While sign-up is closed every /sign-up page is the same notice, so this one says nothing of the phone channel.
  if (!publicEnv.signUpOpen) return { title: "Sign-up isn't open yet", robots: { index: false, follow: false } };
  // A closed page reveals nothing, not even its title.
  if (closed) notFound();
  return { title: "Sign up with your phone", robots: { index: false, follow: false } };
}

export default function PhoneSignUpPage({ searchParams }: PageProps<"/sign-up/phone">) {
  if (!publicEnv.signUpOpen) return <SignUpClosedNotice />;
  if (closed) notFound();
  return (
    <>
      <AuthHeader title="Sign up with your phone" centered />
      <div className="space-y-5">
        <Suspense fallback={null}>
          <AuthNotice searchParams={searchParams} />
        </Suspense>
        <SignUpPhoneForm />
      </div>
      <p className="mt-6 text-center text-sm text-ink-muted">
        Already have an account?{" "}
        <Link href={AUTH_ROUTES.login} className="font-semibold text-link underline underline-offset-2 hover:decoration-2">
          Log in
        </Link>
      </p>
    </>
  );
}
