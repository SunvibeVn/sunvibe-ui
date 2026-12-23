import Link from "next/link";
import { AUTH_ROUTES } from "../constants";
import { AuthHeader } from "./auth-header";

/** Every page under /sign-up while the build has sign-up closed (`publicEnv.signUpOpen`): no form, so nothing is sent. */
export function SignUpClosedNotice() {
  return (
    <>
      <AuthHeader title="Sign-up isn't open yet." />
      <p className="text-sm text-ink-muted">
        Already have an account?{" "}
        <Link href={AUTH_ROUTES.login} className="font-semibold text-link underline underline-offset-2 hover:decoration-2">
          Log in
        </Link>
      </p>
    </>
  );
}
