import { requireEnvironment } from "./environment";

/** Local API the browser calls (dev profile). */
export const API_URL = "http://localhost:8081";

export const API_UNAVAILABLE_REASON =
  `Local API not reachable at ${API_URL} (GET /api/v1/public/provinces failed). ` +
  "Start sunvibe-server with the dev profile to run the owner intake E2E specs.";

let probe: Promise<boolean> | undefined;

/** What is missing of the API: nothing when the public catalog answers. Probed once per worker. */
export async function missingApi(): Promise<string[]> {
  probe ??= fetch(`${API_URL}/api/v1/public/provinces`, { signal: AbortSignal.timeout(3_000) })
    .then((response) => response.ok)
    .catch(() => false);
  return (await probe) ? [] : [`the API at ${API_URL}`];
}

/** True when the API answers; otherwise it throws, so the spec fails instead of skipping itself. */
export const isApiAvailable = async (): Promise<boolean> => requireEnvironment(await missingApi(), API_UNAVAILABLE_REASON);
