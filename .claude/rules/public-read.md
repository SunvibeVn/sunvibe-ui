---
paths:
  - "src/**/*.ts"
  - "src/**/*.tsx"
---
<!-- Generated from .cursor/rules/public-read.mdc by scripts/ai-config (sync); edit the source, then run sync. -->
Applies to the public listing reads and pages: listing detail, search, the sitemap, and the home page list once the
revised listing-search brief makes it a surface of listing-search. Sources: hub
docs/decisions/ADR-012-public-listing-read-path.md (Accepted, decisions 1 to 7, with its "Amendment
2026-12-21" for the search routes) and the "Amendment 2026-11-14" of
ADR-001. The ADRs decide; read them before writing the code. They grant exactly two exceptions to ADR-001, one
revalidation Route Handler and one server-held key; any other still needs its own ADR. A security review covers both
before they ship.

Service key
- A rate budget of the API for the web server: not a user token, and it grants no data. It is sent only on the public
  listing GETs of ADR-012 decision 4, by the server code that renders the surfaces above (their Server Components,
  `generateMetadata` and `"use cache"` lookups) and by `src/app/sitemap.ts` for the sitemap feed. Never by a Server
  Action, any other Route Handler or `proxy.ts`; "see more" is a page rendered per request from the URL, or a browser
  call without the key. The browser never sends or receives it.
- Held in one `server-only` module, read from a variable without NEXT_PUBLIC_: a sensitive variable of the web host
  for production and staging only, with a rotation date, absent from preview builds and client bundles. Never logged,
  never returned or passed as a prop, never in an error, a URL, a cache key or a tag. The header and variable names
  come from the API contract and the slice's spec.
- A page rendered per request (list, search) also sends the visitor's IP in the dedicated header, never
  X-Forwarded-For. The value is the address the web host guarantees, from the source the slice's spec names for each
  host (the platform's own header or helper; behind a reverse proxy, what that proxy writes over the client's value),
  checked to be an IP address. Never a value the visitor can set: Next keeps a client-sent X-Forwarded-For as it is.
  With no trusted source, send no IP header. The IP serves the rate limit only: never logged or stored.
- A `"use cache"` lookup (detail) cannot read request headers: it sends the key without a visitor IP and draws on the
  key's separate budget.
- No user token or cookie goes with these calls.

Pages
- Listing answers are `no-store` from the API; only the web app caches, and only as ADR-012 decisions 5 and 7 say.
  No cached list results (that needs a brief revision, decision 10).
- Free text of a listing is shown as plain text: no clickable link, no structured data (ADR-012 decision 1).
- Detail page: ISR with Cache Components. A `"use cache"` lookup tagged `listing-<code>` and `listings`, awaited before
  any `Suspense`; `cacheLife` revalidate 15 minutes and expire 60, never under 5; `export const instant = false` and
  `export const ensureStatic = "navigation"` (the first request waits for the whole page and its status). Of
  the API's answers only a 404 becomes `notFound()` (a path without a well-formed code, and the placeholder param,
  answer 404 without a call).
- Detail page: any other failure, 429 included, ends in the "thử lại sau" answer with status 500, never a 404 or a 200.
- Search routes (ADR-012 "Amendment 2026-12-21", D12-14): a page that reads the request starts with a 200 under Cache
  Components, so what it finds later has no status of its own for a browser.
  - `/rentals/long-term`: a failed read, 429 included, shows "thử lại sau" inside a 200 with `noindex`, never the
    not-found answer, the empty sentence or a partial list. A malformed page, or one past the end or past 50, calls
    `redirect()` to page 1 with the same filters and order (client-side for a browser).
  - `generateMetadata` returns the `noindex`, from the same read as the page; the error page's own tag is not enough.
    No search page loses its `noindex` before register SV-385 is settled.
  - `/rentals` redirects without reading the query: a real 307 to `/rentals/long-term`, the query dropped.
  - A 404 decided before any request data (switch off) stays a real 404. Production-build tests assert all of this.
- The detail page, `/rentals` and `/rentals/long-term` have no `loading.tsx`, unlike other pages (on the detail page it
  would start the stream before the status is decided). The detail and search pages await their reads before any
  `Suspense` and set `instant = false`. Another surface follows its brief; a failed read never reads as "no listing".
- With the public switch off, the detail and search pages answer the not-found answer; another surface shows no
  listing and follows its brief. The switch is off by default in production, and turning it on there is the owner's.

Revalidation handler
- One Route Handler, POST only, called by the API. It reads the body up to a small limit the slice names (not trusting
  Content-Length), then verifies the Ed25519 signature of `v1:<timestamp>:<raw body>` with the public key (by key id;
  two keys may be valid during a rotation) before it parses the body; the timestamp lies within 5 minutes either way.
  Anything else, an oversized body included, gets one fixed 401. With no public key configured every call gets that
  401; app code holds no default or test key.
- It calls `revalidateTag(tag, { expire: 0 })` and nothing else, only for the tags `listing-sitemap`, `listings` and
  `listing-<code>` with the canonical upper-case code (`TD-XXXX-XXXX`, each X from 2 to 9 or A to Z without I and O).
  Pages tag with that same form.
- It reads and sets no cookie, holds no user token, calls no API and forwards nothing. The public key and key id are
  configuration, not secrets; the private key never reaches the web app.
- `src/app/sitemap.ts` is a metadata route of Next, not this handler and not a further exception.
