"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { OtpInput } from "@/components/ui/otp-input";
import { SubmitButton } from "@/components/ui/submit-button";
import { AUTH_ROUTES } from "../constants";
import { type FormState, initialFormState, readForm } from "../lib/form-state";
import { signUpBrowserDeps } from "../lib/sign-up-browser";
import {
  type ResendState,
  resendSignUpCode,
  type SignUpConflict,
  verifySignUpCode,
} from "../lib/sign-up-flow";
import { useCountdown } from "../lib/use-countdown";

function formatSeconds(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Sign-up step 2: the code. It was already sent in step 1, so the boxes show at once. */
export function SignUpVerifyForm({
  channel,
  sentTo,
  resendAvailableAt,
  onRefused,
}: {
  channel: "EMAIL" | "PHONE";
  sentTo: string;
  resendAvailableAt?: string;
  /** The address goes no further: the section shows the way out instead of this form. */
  onRefused(refusal: { conflict: SignUpConflict; message?: string }): void;
}) {
  const router = useRouter();
  const [confirmState, confirmAction] = useActionState(async (_previous: FormState, formData: FormData) => {
    const outcome = await verifySignUpCode(readForm(formData, ["code"]), signUpBrowserDeps());
    if (!("redirect" in outcome)) {
      if (outcome.conflict) onRefused({ conflict: outcome.conflict, message: outcome.message });
      return outcome;
    }
    router.push(outcome.redirect);
    return { status: "success" } satisfies FormState;
  }, initialFormState);
  const initialResend: ResendState = { status: "idle", resendAvailableAt };
  const [resendState, resendAction, resending] = useActionState(async (previous: ResendState) => {
    const outcome = await resendSignUpCode(signUpBrowserDeps());
    if (!("redirect" in outcome)) return outcome;
    router.push(outcome.redirect);
    return previous;
  }, initialResend);
  const secondsLeft = useCountdown(resendState.resendAvailableAt);
  const waiting = secondsLeft === null || secondsLeft > 0;
  const codeError = confirmState.fieldErrors?.code?.[0];

  return (
    <div className="space-y-5">
      <p className="text-center text-sm break-words text-ink-muted">
        We sent a 6-digit code to <span className="font-semibold text-ink">{sentTo}</span>.{" "}
        <Link
          href={channel === "EMAIL" ? AUTH_ROUTES.signUp : AUTH_ROUTES.signUpPhone}
          className="font-semibold text-link underline underline-offset-2 hover:decoration-2"
        >
          {channel === "EMAIL" ? "Wrong email?" : "Wrong number?"}
        </Link>
      </p>

      {resendState.message && (
        <Alert tone={resendState.status === "error" ? "error" : "success"}>{resendState.message}</Alert>
      )}

      <form action={confirmAction} className="space-y-5">
        {confirmState.message && <Alert tone="error">{confirmState.message}</Alert>}
        <FormField id="code" label="Verification code" error={codeError}>
          <OtpInput
            id="code"
            name="code"
            label="Verification code"
            autoFocus
            invalid={Boolean(codeError)}
            describedBy={codeError ? "code-error" : undefined}
          />
        </FormField>
        <SubmitButton>Verify</SubmitButton>
      </form>

      <form action={resendAction}>
        <Button type="submit" variant="ghost" fullWidth pending={resending} disabled={waiting}>
          {waiting ? `Resend code${secondsLeft ? ` in ${formatSeconds(secondsLeft)}` : ""}` : "Resend code"}
        </Button>
      </form>
    </div>
  );
}
