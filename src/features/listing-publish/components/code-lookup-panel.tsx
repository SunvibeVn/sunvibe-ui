"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { type KeyboardEvent, type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { describedBy, FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import type { ApiResult } from "@/features/auth/client";

import {
  type CallerLine,
  type CodeLookupFound,
  type CodeLookupOutcome,
  codeLookupOutcome,
  isHeldBackAsPhoneNumber,
} from "../lib/code-lookup-model";
import { getListingCodeLookup } from "../services/code-lookup-api";
import type { ListingCodeLookup } from "../types";

/** The longest text the API takes (E07S15b-D10). */
const MAX_LENGTH = 300;
const LINK_CLASS =
  "break-words text-sm font-semibold text-violet-700 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-600";

type CodeLookupPanelProps = {
  /** The lookup call; tests give their own. */
  lookup?: (code: string) => Promise<ApiResult<ListingCodeLookup>>;
};

/** What a Find answers: the lookup's outcome, or that the text was not sent (SV-481). */
type PanelAnswer = CodeLookupOutcome | { kind: "phoneNumber" };

/**
 * "Find a listing by code" on the listing list (listing-detail US-12, spec section 5.1, E07S15b-D12, D13, D16): the
 * code a caller reads out, or the public link they send, sent as typed; the answer of the last Find, with the BR-16 line
 * that applies named in English. A text that looks like a phone number is not sent, and the panel says so (SV-481). No
 * form: Enter and Find run the lookup, and Find waits while one runs. Nothing goes in the address, the history or any
 * storage, and a route Next hides keeps neither the text nor the answer.
 */
export function CodeLookupPanel({ lookup = getListingCodeLookup }: CodeLookupPanelProps) {
  const t = useTranslations("ListingPublish");
  const id = useId();
  const headingId = `${id}-title`;
  const inputId = `${id}-code`;
  const [text, setText] = useState("");
  const [running, setRunning] = useState(false);
  const [answer, setAnswer] = useState<PanelAnswer | null>(null);
  // Each Find takes the next number; an answer shows only while its number is the current one.
  const request = useRef(0);

  // Next keeps this route hidden (Activity): nothing of the lookup stays in it, and an answer that arrives while it is
  // hidden is dropped, so the route shows again as on a first visit (E07S15b-D16).
  useLayoutEffect(() => {
    const counter = request;
    return () => {
      counter.current += 1;
      setText("");
      setRunning(false);
      setAnswer(null);
    };
  }, []);

  const find = () => {
    if (running || text.trim() === "") return;
    document.getElementById(inputId)?.focus();
    if (isHeldBackAsPhoneNumber(text)) {
      setAnswer({ kind: "phoneNumber" });
      return;
    }
    request.current += 1;
    const number = request.current;
    setRunning(true);
    setAnswer(null);
    void lookup(text).then((result) => {
      if (request.current !== number) return;
      setRunning(false);
      setAnswer(codeLookupOutcome(result));
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    find();
  };

  return (
    <section aria-labelledby={headingId} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 id={headingId} className="text-lg font-semibold text-slate-900">
        {t("codeLookup.title")}
      </h2>
      <div role="search" className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1">
          <FormField id={inputId} label={t("codeLookup.label")} hint={t("codeLookup.hint")}>
            <Input
              id={inputId}
              type="text"
              value={text}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={onKeyDown}
              maxLength={MAX_LENGTH}
              autoComplete="off"
              spellCheck={false}
              aria-describedby={describedBy(inputId, undefined, true)}
            />
          </FormField>
        </div>
        <Button className="sm:mt-7" disabled={text.trim() === ""} pending={running} onClick={find}>
          {t("codeLookup.find")}
        </Button>
      </div>
      {running && (
        <p role="status" className="text-sm text-slate-500">
          {t("codeLookup.running")}
        </p>
      )}
      <div aria-live="polite" className="space-y-3">
        {answer !== null && <CodeLookupAnswer outcome={answer} />}
      </div>
    </section>
  );
}

/** The answer of the last Find (spec 5.1): its sentence, then which line applies, then a found listing's result. */
function CodeLookupAnswer({ outcome }: { outcome: PanelAnswer }): ReactNode {
  const t = useTranslations("ListingPublish");
  switch (outcome.kind) {
    case "phoneNumber":
      return (
        <Alert tone="error">
          <p>{t("codeLookup.phoneNumber")}</p>
        </Alert>
      );
    // A session answer: the session screens answer, the panel shows nothing.
    case "hidden":
      return null;
    case "failed":
      return (
        <Alert tone="error">
          <p>{t("codeLookup.failed")}</p>
        </Alert>
      );
    case "ownerRequest":
      return <p className="text-sm text-slate-900">{t("codeLookup.ownerRequest")}</p>;
    case "noMatch":
      return (
        <>
          <p className="text-sm text-slate-900">{t("codeLookup.noMatch")}</p>
          <LineMarks line={outcome.callerLine} />
        </>
      );
    case "found":
      return (
        <>
          <LineMarks line={outcome.callerLine} />
          <FoundListing found={outcome.found} />
        </>
      );
  }
}

/**
 * "Which line to use" (spec 2.5, E07S15b-D14, D15): the BR-16 line by its English name and rule, never its words; then
 * the caller confirmation and no-transfer reminder, and the exact-words line.
 */
function LineMarks({ line }: { line: CallerLine }) {
  const t = useTranslations("ListingPublish");
  return (
    <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <h3 className="text-sm font-semibold text-slate-900">{t("codeLookup.lines.title")}</h3>
      <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
        <li>{t(line === "readBack" ? "codeLookup.lines.readBack" : "codeLookup.lines.channelLine")}</li>
        <li>{t("codeLookup.lines.ifReported")}</li>
        <li>{t("codeLookup.lines.exactWords")}</li>
      </ul>
    </div>
  );
}

function Term({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-3">
      <dt className="font-medium text-slate-600">{label}</dt>
      <dd className="min-w-0 break-words text-slate-900">{children}</dd>
    </div>
  );
}

/** A found listing (spec 2.4): no real location, no staff id; the state, the reasons and the Sale are for staff only. */
function FoundListing({ found }: { found: CodeLookupFound }) {
  const t = useTranslations("ListingPublish");
  const notRecorded = t("codeLookup.notRecorded");
  return (
    <div className="space-y-3">
      <dl className="space-y-2 text-sm">
        <Term label={t("codeLookup.labels.code")}>{found.code}</Term>
        <Term label={t("codeLookup.labels.type")}>{found.typeKey === null ? notRecorded : t(found.typeKey)}</Term>
        <Term label={t("codeLookup.labels.ward")}>
          {found.place === null
            ? notRecorded
            : t("codeLookup.place", { ward: found.place.ward, kind: t(found.place.kindKey), province: found.place.province })}
        </Term>
        <Term label={t("codeLookup.labels.state")}>{t(found.stateKey)}</Term>
        <Term label={t("codeLookup.labels.publicPage")}>
          <p>{t(found.shownKey)}</p>
          {found.lines.length > 0 && (
            <ul className="mt-1 space-y-0.5 text-slate-700">
              {found.lines.map((line, index) => (
                <li key={`${index}:${line.key}`} className="break-words">
                  {t(line.key)}
                  {line.kind === "reason" && line.groupKeys.length > 0 && (
                    <ul className="mt-0.5 list-disc space-y-0.5 pl-6 text-slate-600">
                      {line.groupKeys.map((groupKey, groupIndex) => (
                        <li key={`${groupIndex}:${groupKey}`}>{t(groupKey)}</li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Term>
        <Term label={t("codeLookup.labels.sale")}>
          <p>{found.saleName ?? t("codeLookup.noSale")}</p>
          {found.assignedToViewer && <p className="mt-0.5 text-slate-700">{t("codeLookup.youAreTheSale")}</p>}
        </Term>
      </dl>
      <p className="text-sm text-slate-600">{t("codeLookup.internal")}</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Link href={found.href} prefetch={false} className={LINK_CLASS}>
          {t("codeLookup.openListing")}
        </Link>
        <Link href={found.historyHref} prefetch={false} className={LINK_CLASS}>
          {t("codeLookup.openHistory")}
        </Link>
      </div>
    </div>
  );
}
