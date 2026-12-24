// Public entry point for Client Components (error boundaries, signed-in calls); no server-only code.
export { AuthError } from "./components/auth-error";
export { apiClient, callApi, uploadWithBearer } from "./session/api-client";
export type {
  ApiCall,
  ApiResult,
  BearerUploadInput,
  BearerUploadResult,
  CallApi,
  CallOptions,
  UploadWithBearer,
} from "./session/api-client";
export { RequireRole } from "./components/require-role";
export { RequireSession } from "./components/require-session";
export { SessionOutageNotice } from "./components/session-outage-notice";
export { useSessionTexts } from "./components/session-screens";
export { englishSessionTexts } from "./lib/english-session-texts";
export { ForbiddenNotice } from "./components/forbidden-notice";
export type { SessionTexts } from "./lib/session-view";
export { signedInUserId, useSession } from "./session/use-session";
export { useSignOutHere } from "./session/sign-out-here";
export type { SessionSnapshot, SessionUser } from "./session/session-store";
export { hasAnyRole } from "./lib/session-view";
