/**
 * Fails the calling spec when something it needs is not there (SV-254). The readiness checks of this folder used to
 * answer false, the specs skipped themselves, and a run that tested nothing ended green. `missing` holds names only,
 * never the value of a password.
 */
export function requireEnvironment(missing: string[], reason: string): true {
  if (missing.length === 0) return true;
  throw new Error(`${reason} Missing: ${missing.join(", ")}.`);
}
