import type { components } from "@/api/generated/schema";
import { callApi, type ApiResult, type CallApi } from "@/features/auth/client";
import {
  type EligibleAssignee,
  type LeadDetail,
  type LeadStatus,
  type LeadSummary,
  PROVINCE_CODE,
  type Ward,
} from "@/features/lead-shared";
import { getSurvey, type SurveyBlock } from "@/features/surveys";
import { createPublicClient, toPublicResult, type PublicApiResult } from "@/lib/api";

import { dedupeInflight } from "../lib/inflight";
import type { ListApiQuery, Scope } from "../lib/list-url-state";
import type { AssignLeadsResult, LeadHistoryPage, LeadIntentChangePage, LeadNoteResult, LeadPage } from "../types";

type Schemas = components["schemas"];

/** Signed-in calls go through `callApi` (Bearer from memory); tests pass a fake. */
export type OwnerLeadsDeps = { callApi: CallApi };

const DEFAULT_DEPS: OwnerLeadsDeps = { callApi };

/** A request-code lookup finds at most one lead; a small page is enough. */
const CODE_LOOKUP_SIZE = 5;

/** The wards endpoint is public: an anonymous client, never a Bearer (data-fetching.mdc). Tests pass a fake client. */
export type WardsDeps = { client?: ReturnType<typeof createPublicClient> };

export type AddNoteInput = Pick<Schemas["AddLeadNoteRequest"], "note" | "nextActionAt" | "completedNextActionAt">;
export type ChangeStatusInput = Omit<Schemas["ChangeLeadStatusRequest"], "toStatus"> & { toStatus: LeadStatus };
export type AssignLeadInput = Schemas["AssignLeadRequest"];
/** The bulk assignment body: the person, the optional note and 1 to 20 leads with the versions of the list rows. */
export type AssignLeadsInput = Schemas["AssignLeadsRequest"];
/** A rental price in the unit of the new intent (NIGHT for short-term, MONTH for long-term); amount in whole VND. */
export type RentalPriceInput = { amount: number; currency: "VND"; unit: "NIGHT" | "MONTH" };
/** The requirement change body (survey-schedule A-17): `askingPrice` always present, `null` for no price. */
export type ChangeIntentInput = Omit<Schemas["ChangeLeadIntentRequest"], "newIntent" | "askingPrice"> & {
  newIntent: "SHORT_TERM_RENT" | "LONG_TERM_RENT";
  askingPrice: RentalPriceInput | null;
};

/** GET /api/v1/staff/owner-leads. `query` comes from `toApiQuery`, which never holds an empty value. */
export function listLeads(query: ListApiQuery, deps: OwnerLeadsDeps = DEFAULT_DEPS): Promise<ApiResult<LeadPage>> {
  return deps.callApi((client) => client.GET("/api/v1/staff/owner-leads", { params: { query } }));
}

/**
 * GET /api/v1/staff/owner-leads/{leadId}. Calls for the same lead by the same user that overlap share one request (dev
 * double render, a retry while loading); a settled answer is never kept, so every open reads the server again. The key
 * holds `userId` (the signed-in user's id), so a request started for one user is never handed to another one who signs
 * in while it is still running (spec 5.2).
 */
export function getLead(
  leadId: string,
  userId: string,
  deps: OwnerLeadsDeps = DEFAULT_DEPS,
): Promise<ApiResult<LeadDetail>> {
  return detailLoader(deps)({ leadId, userId });
}

type DetailKey = { leadId: string; userId: string };

const detailLoaders = new WeakMap<CallApi, (key: DetailKey) => Promise<ApiResult<LeadDetail>>>();

/** One in-flight table per `callApi`, so a fake in a test never meets the real one; keys are `userId` + `leadId`. */
function detailLoader(deps: OwnerLeadsDeps): (key: DetailKey) => Promise<ApiResult<LeadDetail>> {
  let loader = detailLoaders.get(deps.callApi);
  if (loader === undefined) {
    const byKey = dedupeInflight((joined: string) => {
      const leadId = joined.slice(joined.indexOf(":") + 1);
      return deps.callApi((client) =>
        client.GET("/api/v1/staff/owner-leads/{leadId}", { params: { path: { leadId } } }),
      );
    });
    // A user id is alphanumeric, so the first ":" always ends it.
    loader = ({ leadId, userId }) => byKey(`${userId}:${leadId}`);
    detailLoaders.set(deps.callApi, loader);
  }
  return loader;
}

/**
 * GET /api/v1/staff/owner-leads/{leadId}/survey for the detail page, read with the detail (survey-schedule spec 6.1).
 * Overlapping calls of the same user for the same lead share one request, as `getLead`: every read writes a survey
 * access-log row (A-13), so a development double render must not read twice.
 */
export function getLeadSurvey(
  leadId: string,
  userId: string,
  deps: OwnerLeadsDeps = DEFAULT_DEPS,
): Promise<ApiResult<SurveyBlock>> {
  return surveyLoader(deps)({ leadId, userId });
}

const surveyLoaders = new WeakMap<CallApi, (key: DetailKey) => Promise<ApiResult<SurveyBlock>>>();

function surveyLoader(deps: OwnerLeadsDeps): (key: DetailKey) => Promise<ApiResult<SurveyBlock>> {
  let loader = surveyLoaders.get(deps.callApi);
  if (loader === undefined) {
    const byKey = dedupeInflight((joined: string) => getSurvey(joined.slice(joined.indexOf(":") + 1), deps));
    loader = ({ leadId, userId }) => byKey(`${userId}:${leadId}`);
    surveyLoaders.set(deps.callApi, loader);
  }
  return loader;
}

/**
 * GET /api/v1/staff/owner-leads/{leadId}/activities: one page of the History, newest entry first; without `cursor` the
 * newest page. The cursor goes back as the string it came as: a number would lose its last digits. Every call writes an
 * access-log row, so a page is read only when it is shown.
 */
export function readHistoryPage(
  leadId: string,
  cursor?: string,
  deps: OwnerLeadsDeps = DEFAULT_DEPS,
): Promise<ApiResult<LeadHistoryPage>> {
  return deps.callApi((client) =>
    client.GET("/api/v1/staff/owner-leads/{leadId}/activities", {
      params: { path: { leadId }, query: cursor === undefined ? {} : { cursor } },
    }),
  );
}

/**
 * The newest page of the History for an opening of the lead: overlapping calls of the same user for the same lead share
 * one request, as `getLead`. A read after a command goes through `readHistoryPage`: an answer asked for before the
 * command would not hold its entry.
 */
export function getLeadHistory(
  leadId: string,
  userId: string,
  deps: OwnerLeadsDeps = DEFAULT_DEPS,
): Promise<ApiResult<LeadHistoryPage>> {
  return historyLoader(deps)({ leadId, userId });
}

const historyLoaders = new WeakMap<CallApi, (key: DetailKey) => Promise<ApiResult<LeadHistoryPage>>>();

function historyLoader(deps: OwnerLeadsDeps): (key: DetailKey) => Promise<ApiResult<LeadHistoryPage>> {
  let loader = historyLoaders.get(deps.callApi);
  if (loader === undefined) {
    const byKey = dedupeInflight((joined: string) => readHistoryPage(joined.slice(joined.indexOf(":") + 1), undefined, deps));
    loader = ({ leadId, userId }) => byKey(`${userId}:${leadId}`);
    historyLoaders.set(deps.callApi, loader);
  }
  return loader;
}

/**
 * POST /api/v1/staff/owner-leads/{leadId}/activities with the Idempotency-Key of the note: the API saves the same key and
 * note of one user once within 24 hours and answers a repeat with the first entry (`replayed`).
 */
export function addNote(
  leadId: string,
  input: AddNoteInput,
  idempotencyKey: string,
  deps: OwnerLeadsDeps = DEFAULT_DEPS,
): Promise<ApiResult<LeadNoteResult>> {
  return deps.callApi((client) =>
    client.POST("/api/v1/staff/owner-leads/{leadId}/activities", {
      params: { path: { leadId }, header: { "Idempotency-Key": idempotencyKey } },
      body: input,
    }),
  );
}

/** POST /api/v1/staff/owner-leads/{leadId}/status-changes. */
export function changeStatus(
  leadId: string,
  input: ChangeStatusInput,
  deps: OwnerLeadsDeps = DEFAULT_DEPS,
): Promise<ApiResult<LeadSummary>> {
  return deps.callApi((client) =>
    client.POST("/api/v1/staff/owner-leads/{leadId}/status-changes", { params: { path: { leadId } }, body: input }),
  );
}

/** POST /api/v1/staff/owner-leads/{leadId}/assign. */
export function assignLead(
  leadId: string,
  input: AssignLeadInput,
  deps: OwnerLeadsDeps = DEFAULT_DEPS,
): Promise<ApiResult<LeadSummary>> {
  return deps.callApi((client) =>
    client.POST("/api/v1/staff/owner-leads/{leadId}/assign", { params: { path: { leadId } }, body: input }),
  );
}

/**
 * POST /api/v1/staff/owner-leads/assignments (acquisition-owner-lead-bulk-assign): several leads to one person in one
 * call, 200 with one outcome per lead. Never retried here: the caller reports a lost answer as an unknown outcome.
 */
export function assignLeads(
  input: AssignLeadsInput,
  deps: OwnerLeadsDeps = DEFAULT_DEPS,
): Promise<ApiResult<AssignLeadsResult>> {
  return deps.callApi((client) => client.POST("/api/v1/staff/owner-leads/assignments", { body: input }));
}

/** POST /api/v1/staff/owner-leads/{leadId}/intent-changes (survey-schedule US-5): the new requirement with its basis. */
export function changeIntent(
  leadId: string,
  input: ChangeIntentInput,
  deps: OwnerLeadsDeps = DEFAULT_DEPS,
): Promise<ApiResult<LeadSummary>> {
  return deps.callApi((client) =>
    client.POST("/api/v1/staff/owner-leads/{leadId}/intent-changes", { params: { path: { leadId } }, body: input }),
  );
}

/**
 * GET /api/v1/staff/owner-leads/{leadId}/intent-changes: at most 20 requirement changes, newest first, behind the change
 * to the cycle `beforeCycle`. The newest ones come with the lead.
 */
export function readIntentChangePage(
  leadId: string,
  beforeCycle: number,
  deps: OwnerLeadsDeps = DEFAULT_DEPS,
): Promise<ApiResult<LeadIntentChangePage>> {
  return deps.callApi((client) =>
    client.GET("/api/v1/staff/owner-leads/{leadId}/intent-changes", { params: { path: { leadId }, query: { beforeCycle } } }),
  );
}

/** GET /api/v1/staff/owner-lead-assignees (not paged, at most 500). */
export function listAssignees(deps: OwnerLeadsDeps = DEFAULT_DEPS): Promise<ApiResult<EligibleAssignee[]>> {
  return deps.callApi((client) => client.GET("/api/v1/staff/owner-lead-assignees"));
}

/**
 * GET /api/v1/public/provinces/48/wards through the anonymous client (no Bearer). Never throws: a client that cannot
 * be built (missing API URL) is a `network` result, like a failed request.
 */
export async function listWards(deps: WardsDeps = {}): Promise<PublicApiResult<Ward[]>> {
  try {
    const client = deps.client ?? createPublicClient();
    return await toPublicResult(
      client.GET("/api/v1/public/provinces/{provinceCode}/wards", {
        params: { path: { provinceCode: PROVINCE_CODE } },
      }),
    );
  } catch {
    return { ok: false, kind: "network" };
  }
}

/**
 * Finds one lead by its request code in `scope` ("all" for an `ALL` viewer, "mine" otherwise). No `status` is sent,
 * so a closed original is found too (spec 5.4, C-21).
 */
export function findLeadByRequestCode(
  code: string,
  scope: Extract<Scope, "mine" | "all">,
  deps: OwnerLeadsDeps = DEFAULT_DEPS,
): Promise<ApiResult<LeadPage>> {
  return deps.callApi((client) =>
    client.GET("/api/v1/staff/owner-leads", {
      params: { query: { requestCode: code, scope, page: 0, size: CODE_LOOKUP_SIZE } },
    }),
  );
}
