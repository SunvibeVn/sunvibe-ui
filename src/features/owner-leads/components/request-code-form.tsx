"use client";

import { useTranslations } from "next-intl";
import { useActionState, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { requestCodeOf } from "../lib/duplicate-input";

type RequestCodeFormProps = {
  /** The code the list is narrowed to now, from the URL. */
  code: string | undefined;
  /** A whole request code, or null to drop the one in the URL. */
  onCode: (code: string | null) => void;
};

type CodeCheck = { invalid: boolean };

/**
 * Finds one lead by its request code on the navy filter bar (SV-198). Only a whole code goes on to the URL and the API:
 * any other text, a phone number or a name, stays in the field with a message. The field has no `name`, so the text
 * cannot reach a URL through a native submit either.
 */
export function RequestCodeForm({ code, onCode }: RequestCodeFormProps) {
  const t = useTranslations("OwnerLeads");
  const inputId = useId();
  const errorId = useId();
  const [text, setText] = useState(code ?? "");
  // The field follows the URL ("Clear filters", a tab, Back). Adjusted while rendering, so no frame shows the old code.
  const [shownCode, setShownCode] = useState(code);
  if (shownCode !== code) {
    setShownCode(code);
    setText(code ?? "");
  }

  const [check, submit] = useActionState((): CodeCheck => {
    const typed = requestCodeOf(text);
    if (typed === null && (text.trim() !== "" || code === undefined)) return { invalid: true };
    setText(typed ?? "");
    if (typed !== (code ?? null)) onCode(typed);
    return { invalid: false };
  }, { invalid: false });

  // The message belongs to the submit that made it; editing hides it.
  const [dismissed, setDismissed] = useState<CodeCheck | null>(null);
  const invalid = check.invalid && dismissed !== check;

  return (
    <form action={submit} noValidate className="max-w-md">
      <label htmlFor={inputId} className="mb-1 block text-sm font-semibold text-white">
        {t("filters.code")}
      </label>
      <div className="flex items-stretch gap-2">
        <Input
          id={inputId}
          value={text}
          invalid={invalid}
          aria-describedby={invalid ? errorId : undefined}
          placeholder={t("filters.codePlaceholder")}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          onChange={(event) => {
            setText(event.target.value);
            setDismissed(check);
          }}
        />
        <Button type="submit" variant="inverse" className="shrink-0">
          {t("filters.codeFind")}
        </Button>
      </div>
      {invalid && (
        <p id={errorId} role="alert" className="mt-1 inline-block rounded bg-white px-2 py-0.5 text-xs text-rose-800">
          {t("filters.codeInvalid")}
        </p>
      )}
    </form>
  );
}
