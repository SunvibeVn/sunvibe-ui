import type { ApiResult } from "@/features/auth/client";
import { runWrite, type UnsureOutcome } from "@/features/lead-shared";

import { recordPaper } from "../services/agreement-api";
import type { BrokerageAgreementPaperRecordRequest } from "../types";

import type { PaperDocumentField } from "./paper-record-form";
import { type EligibilityKey, reasonText } from "./reason-text";

/** The reason groups of one version the server refused, by its place in the request (`index`), in the answer's order. */
export type PaperVersionGroups = { index: number; groupKeys: EligibilityKey[] };

/** What one record of the signed agreement ended with, for the record dialog (brokerage-agreement E05-S11, spec section 6). */
export type PaperRecordOutcome =
  | { kind: "recorded" }
  /**
   * `reload`: a version changed or no longer awaits its signed agreement (the page is out of date); `statementOutdated`:
   * the statement changed since the page read it; `ownersDiffer`: the versions are not for one owner; `notAssignee`: the
   * viewer is not the lead's assigned Sale of every version; `notFound`: an agreement is unknown or not visible.
   */
  | { kind: "refused"; reason: "reload" | "statementOutdated" | "ownersDiffer" | "notAssignee" | "notFound" }
  /** A unit cannot get an agreement now: the groups of each version refused, the versions in the order sent. */
  | { kind: "refused"; reason: "notEligible"; versions: PaperVersionGroups[] }
  /** The server refused a value: one text per field of the document, and the places of the versions it named. */
  | {
      kind: "refused";
      reason: "fields";
      fields: Partial<Record<PaperDocumentField, EligibilityKey>>;
      invalidVersions: number[];
    }
  | { kind: "failed"; correlationId?: string };

export type PaperRecordFlowDeps = {
  recordPaper(body: BrokerageAgreementPaperRecordRequest): Promise<ApiResult<undefined>>;
};

const DEFAULT_DEPS: PaperRecordFlowDeps = { recordPaper: (body) => recordPaper(body) };

const DOCUMENT_PREFIX = "document.";
const GROUP_PREFIX = "reasonGroups.";
/** An entry on one version of the request: `versions[i]`, or one of its fields `versions[i].<field>`. */
const VERSION_ENTRY = /^versions\[(\d+)\](?:\.(.+))?$/;

/**
 * A server 400 entry on a field of the document, read after the browser's checks passed: a text's entry is the character
 * rule, since the browser holds the lengths; the date's is its window; the type's is an annex with a version 1.
 */
const DOCUMENT_FIELD_TEXT: Record<PaperDocumentField, EligibilityKey> = {
  type: "paperRecord.errors.documentType",
  number: "paperRecord.errors.characters",
  signedOn: "paperRecord.errors.signedOn",
  ownerSignatoryName: "paperRecord.errors.characters",
  sunvibeSignatoryName: "paperRecord.errors.characters",
  sunvibeSignatoryTitle: "paperRecord.errors.characters",
};

const isDocumentField = (field: string): field is PaperDocumentField => Object.hasOwn(DOCUMENT_FIELD_TEXT, field);

/** The place and the rest of an entry on a version the request sent; null for any other entry. */
function versionEntry(field: string, sent: number): { index: number; rest: string | null } | null {
  const match = VERSION_ENTRY.exec(field);
  if (match === null) return null;
  const index = Number(match[1]);
  return index < sent ? { index, rest: match[2] ?? null } : null;
}

/** The groups of each version, from the entries `versions[i].reasonGroups.<GROUP>`; the versions by their place. */
function groupsByVersion(fields: readonly string[], sent: number): PaperVersionGroups[] {
  const byIndex = new Map<number, EligibilityKey[]>();
  for (const field of fields) {
    const entry = versionEntry(field, sent);
    if (entry === null || entry.rest === null || !entry.rest.startsWith(GROUP_PREFIX)) continue;
    const keys = byIndex.get(entry.index) ?? [];
    keys.push(reasonText(entry.rest.slice(GROUP_PREFIX.length)));
    byIndex.set(entry.index, keys);
  }
  return [...byIndex.entries()].sort(([a], [b]) => a - b).map(([index, groupKeys]) => ({ index, groupKeys }));
}

/** A 400 whose entries all name a field of the document or a version sent, per field and place; null otherwise. */
function fieldsOf(fields: readonly string[], sent: number): Extract<PaperRecordOutcome, { reason: "fields" }> | null {
  if (fields.length === 0) return null;
  const documentFields: Partial<Record<PaperDocumentField, EligibilityKey>> = {};
  const invalid = new Set<number>();
  for (const field of fields) {
    const name = field.startsWith(DOCUMENT_PREFIX) ? field.slice(DOCUMENT_PREFIX.length) : null;
    if (name !== null && isDocumentField(name)) {
      documentFields[name] = DOCUMENT_FIELD_TEXT[name];
      continue;
    }
    const entry = versionEntry(field, sent);
    if (entry === null) return null;
    invalid.add(entry.index);
  }
  return { kind: "refused", reason: "fields", fields: documentFields, invalidVersions: [...invalid].sort((a, b) => a - b) };
}

/**
 * Records the signed document for every version of the request once (brokerage-agreement US-2 AC-1, AC-4, S11-D4) and
 * reads the answer by kind, status, `code` and field, never by message (UF-8): 204 → `recorded`; 409
 * `CONCURRENT_MODIFICATION` or `AGREEMENT_NOT_AWAITING_PAPER_RECORD` → `reload`; 409 `AGREEMENT_STATEMENT_OUTDATED` →
 * `statementOutdated`; 409 `AGREEMENT_PAPER_OWNERS_DIFFER` → `ownersDiffer`; 409 `AGREEMENT_NOT_ELIGIBLE` →
 * `notEligible` with each version's group texts; 403 `AGREEMENT_ASSIGNEE_ONLY` → `notAssignee`; 404 and 403 `FORBIDDEN`
 * → `notFound`; 400 whose entries all name a field of the document or a version sent → `fields`; a busy server or an
 * unknown outcome as `runWrite` reads it; any other answer → `failed` with its support code. No value of the body is part
 * of an outcome (BR-17).
 */
export async function submitPaperRecord(
  body: BrokerageAgreementPaperRecordRequest,
  deps: PaperRecordFlowDeps = DEFAULT_DEPS,
): Promise<PaperRecordOutcome | UnsureOutcome> {
  return runWrite(() => deps.recordPaper(body), (result) => paperOutcomeOf(result, body.versions.length));
}

/** Reads an answer that says what became of the request, which held `sent` versions. */
function paperOutcomeOf(result: ApiResult<undefined>, sent: number): PaperRecordOutcome {
  if (result.ok) return { kind: "recorded" };
  if (result.kind !== "http") return { kind: "failed" };

  const { status, code, fieldErrors, correlationId } = result;
  const entries = fieldErrors.map((entry) => entry.field);
  if (status === 409 && (code === "CONCURRENT_MODIFICATION" || code === "AGREEMENT_NOT_AWAITING_PAPER_RECORD")) {
    return { kind: "refused", reason: "reload" };
  }
  if (status === 409 && code === "AGREEMENT_STATEMENT_OUTDATED") return { kind: "refused", reason: "statementOutdated" };
  if (status === 409 && code === "AGREEMENT_PAPER_OWNERS_DIFFER") return { kind: "refused", reason: "ownersDiffer" };
  if (status === 409 && code === "AGREEMENT_NOT_ELIGIBLE") {
    return { kind: "refused", reason: "notEligible", versions: groupsByVersion(entries, sent) };
  }
  if (status === 403 && code === "AGREEMENT_ASSIGNEE_ONLY") return { kind: "refused", reason: "notAssignee" };
  if (status === 404 || (status === 403 && code === "FORBIDDEN")) return { kind: "refused", reason: "notFound" };
  if (status === 400 && code === "VALIDATION_FAILED") {
    const fields = fieldsOf(entries, sent);
    if (fields !== null) return fields;
  }
  return correlationId === undefined ? { kind: "failed" } : { kind: "failed", correlationId };
}
