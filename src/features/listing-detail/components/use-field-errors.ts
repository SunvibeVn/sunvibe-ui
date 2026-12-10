"use client";

import { useState } from "react";
import type { z } from "zod";

import { type FieldErrors, fieldErrorsOf, type ReportField } from "../lib/form-state";

type ClientErrors = {
  /** The action's errors these client checks belong to; new action errors start them over. */
  source: FieldErrors | undefined;
  /** The problem a blur found in a field, or `undefined` for none. */
  checked: FieldErrors;
  /** The fields changed since the action's errors came. */
  changed: readonly ReportField[];
};

/**
 * The errors under the fields of the report form (forms.mdc), as listing-publish's: the action's, until the field changes;
 * a blur checks the field against the schema with the current values. A new answer of the action replaces both.
 */
export function useFieldErrors(schema: z.ZodType, values: unknown, actionErrors: FieldErrors | undefined) {
  const [client, setClient] = useState<ClientErrors>({ source: actionErrors, checked: {}, changed: [] });
  const current: ClientErrors = client.source === actionErrors ? client : { source: actionErrors, checked: {}, changed: [] };

  function onBlur(field: ReportField) {
    const result = schema.safeParse(values);
    const problem = result.success ? undefined : fieldErrorsOf(result.error)[field];
    setClient({ ...current, checked: { ...current.checked, [field]: problem } });
  }

  function changed(field: ReportField) {
    if (current.changed.includes(field)) return;
    setClient({ ...current, changed: [...current.changed, field] });
  }

  function errorFor(field: ReportField) {
    if (field in current.checked) return current.checked[field];
    return current.changed.includes(field) ? undefined : actionErrors?.[field];
  }

  return { onBlur, changed, errorFor };
}
