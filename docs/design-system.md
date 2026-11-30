# 43Space design system

The one source of the 43Space design standard of sunvibe-ui: its tokens, its shared components and the rules for using
them. The values live in `src/app/globals.css`; this document describes them, and `src/app/design-tokens.test.ts` fails
when the two differ (`npm test`). It is a reference, not an agent rule.

## Authority

- The owner fixed two values on 2026-11-29: the header background `#07452E` ("Header #07452E") and the primary button
  background `#16241F` ("Nút chính #16241F"). They are used exactly, with no tint or transparency, in their normal state
  (DSF-D14), and nothing changes them.
- Every other value of this document (colours, type sizes, radius, spacing, elevation) is a `[DEL-8] proposal` of the
  task that introduced the standard, passed by its reviews; it is not an owner approval and the owner may change it.
- Business source: the hub brief `docs/features/design/design-system-foundation/brief/design-system-foundation-brief.md`
  and its spec `docs/features/design/design-system-foundation/impl/specs/2026-11-30-design-system-foundation-spec.md`.
- Light theme only: no dark values and no `prefers-color-scheme` rule.

## Tokens

Tailwind CSS v4 turns each token into utilities: `--color-<name>` into `bg-<name>`, `text-<name>`, `border-<name>`,
`outline-<name>`, `ring-<name>`; `--text-<name>` into a font size with its line height; `--radius-<name>` into
`rounded-<name>`; `--shadow-<name>` into `shadow-<name>`; `--container-<name>` into `max-w-<name>`. No colour token
shares its name with a type token.

<!-- tokens:start -->

| Token | Value | Role | Source |
|---|---|---|---|
| `--color-brand` | `#07452E` | header and footer surface, brand surfaces; text of the `inverse` button | owner 2026-11-29 |
| `--color-primary` | `#16241F` | background of the primary button, normal state | owner 2026-11-29 |
| `--color-primary-hover` | `#2A3D35` | primary button on hover and press | [DEL-8] proposal |
| `--color-surface` | `#FFFFFF` | page, cards, controls, `secondary` and `inverse` buttons; outer band of the control focus | [DEL-8] proposal |
| `--color-surface-muted` | `#F4F7F5` | sections, read-only controls, neutral badge, tracks | [DEL-8] proposal |
| `--color-brand-tint` | `#E3F0EA` | hover of `secondary`, `ghost`, `inverse` buttons and of linked cards; light brand chips | [DEL-8] proposal |
| `--color-ink` | `#16241F` | body text and headings | [DEL-8] proposal |
| `--color-ink-muted` | `#4A5853` | secondary text, hints, table headers | [DEL-8] proposal |
| `--color-ink-subtle` | `#66736E` | placeholders, "(optional)", captions | [DEL-8] proposal |
| `--color-ink-inverse` | `#FFFFFF` | text and icons on the brand and primary colours | [DEL-8] proposal |
| `--color-ink-inverse-muted` | `#CFE0D8` | secondary text and links on the brand surface | [DEL-8] proposal |
| `--color-line` | `#D3DBD7` | dividers, card, dialog and table borders (decorative) | [DEL-8] proposal |
| `--color-line-strong` | `#7A8782` | borders that identify a control: inputs, selects, `secondary` button, pagination links | [DEL-8] proposal |
| `--color-line-inverse` | `#2F6B53` | dividers and chip borders on the brand surface (decorative) | [DEL-8] proposal |
| `--color-link` | `#07452E` | links on light surfaces, always underlined | [DEL-8] proposal |
| `--color-focus` | `#07452E` | focus outline on light surfaces; inner band of the control focus | [DEL-8] proposal |
| `--color-focus-inverse` | `#FFFFFF` | focus outline on the brand surface | [DEL-8] proposal |
| `--color-disabled-surface` | `#E5EAE8` | disabled button and control | [DEL-8] proposal |
| `--color-disabled-ink` | `#5C6762` | text of a disabled button or control | [DEL-8] proposal |
| `--color-error` | `#B42318` | error text, invalid border, error icon | [DEL-8] proposal |
| `--color-error-surface` | `#FEF3F2` | error alert and badge | [DEL-8] proposal |
| `--color-error-line` | `#F4B7B2` | error alert and badge border (decorative) | [DEL-8] proposal |
| `--color-warning` | `#8A4B00` | warning text and icon; test banner text | [DEL-8] proposal |
| `--color-warning-surface` | `#FFF8E6` | warning alert, badge, test banner | [DEL-8] proposal |
| `--color-warning-line` | `#F5D28A` | warning border (decorative) | [DEL-8] proposal |
| `--color-success` | `#067647` | success text and icon | [DEL-8] proposal |
| `--color-success-surface` | `#ECFDF3` | success alert and badge | [DEL-8] proposal |
| `--color-success-line` | `#A6DDBE` | success border (decorative) | [DEL-8] proposal |
| `--color-info` | `#1D4F91` | info text and icon | [DEL-8] proposal |
| `--color-info-surface` | `#EFF5FC` | info alert and badge | [DEL-8] proposal |
| `--color-info-line` | `#B7CDEB` | info border (decorative) | [DEL-8] proposal |
| `--text-caption` | `0.75rem` | hints, captions, badges | [DEL-8] proposal |
| `--text-caption--line-height` | `1rem` | line height of `text-caption` | [DEL-8] proposal |
| `--text-small` | `0.875rem` | buttons, labels, alerts, controls from `sm` | [DEL-8] proposal |
| `--text-small--line-height` | `1.25rem` | line height of `text-small` | [DEL-8] proposal |
| `--text-body` | `1rem` | body text; controls below `sm` (16px, no zoom on iOS) | [DEL-8] proposal |
| `--text-body--line-height` | `1.5rem` | line height of `text-body` | [DEL-8] proposal |
| `--text-title` | `1.125rem` | card and section titles; the name below `sm` | [DEL-8] proposal |
| `--text-title--line-height` | `1.75rem` | line height of `text-title` | [DEL-8] proposal |
| `--text-heading` | `1.5rem` | page headings; the 43Space name | [DEL-8] proposal |
| `--text-heading--line-height` | `2rem` | line height of `text-heading` | [DEL-8] proposal |
| `--text-display` | `2.25rem` | the largest headings of public pages | [DEL-8] proposal |
| `--text-display--line-height` | `2.5rem` | line height of `text-display` | [DEL-8] proposal |
| `--radius-control` | `0.5rem` | buttons, inputs, selects, pagination links | [DEL-8] proposal |
| `--radius-card` | `0.75rem` | cards, alerts, dialogs | [DEL-8] proposal |
| `--radius-pill` | `9999px` | badges, chips | [DEL-8] proposal |
| `--spacing` | `0.25rem` | the spacing base (Tailwind's own, written down) | [DEL-8] proposal |
| `--container-page` | `72rem` | page width, `max-w-page` | [DEL-8] proposal |
| `--shadow-raised` | `0 8px 24px rgb(22 36 31 / 0.12)` | dialogs and a `Card` given `raised` | [DEL-8] proposal |

Legacy palette, kept unchanged for the remaining surfaces of the survey (auth, account and workspace screens) and never
for new code:

| Token | Value | Kept for |
|---|---|---|
| `--color-navy-950` | `#04052b` | the navy pages, panels and bars of the remaining surfaces, the workspace filter bar (owner 2026-10-23, L-3) among them |
| `--color-navy-900` | `#0c0e45` | the same surfaces |
| `--color-navy-800` | `#181b5c` | the same surfaces |
| `@utility bg-brand-gradient` | orange gradient `#f3a738` 0%, `#d47000` 45%, `#9e4600` 80%, `#803800` 100% | the auth panels, the account cards and the workspace "+" of the history (owner 2026-10-23, D-4) |

<!-- tokens:end -->

## Contrast pairs

WCAG 2.2 AA. Kinds: `text` at least 4.5:1 (normal text); `ui` at least 3:1 (a border that identifies a control, a focus
indicator, an icon that carries meaning, the edge of a button against its surface); `pair` at least 9:1 (the two colours
of the two-colour focus indicator of controls: two colours 9:1 apart leave one of them at 3:1 or more against any
surface, WCAG technique C40). The ratios are computed from the values of `globals.css` with the WCAG relative-luminance
formula; the test computes them again and fails on a pair under its threshold or a ratio that is not current.

Every colour pair on which a shared component or a normalized surface puts text, a control border, an icon or a focus
indicator is a row of this table. A new pair enters the table in the same change that uses it.

<!-- contrast:start -->

| Foreground | Background | Kind | Ratio |
|---|---|---|---|
| ink | surface | text | 16.08 |
| ink | surface-muted | text | 14.90 |
| ink | brand-tint | text | 13.72 |
| ink-muted | surface | text | 7.47 |
| ink-muted | surface-muted | text | 6.92 |
| ink-subtle | surface | text | 4.95 |
| ink-subtle | surface-muted | text | 4.59 |
| ink-inverse | brand | text | 11.05 |
| ink-inverse-muted | brand | text | 8.06 |
| ink-inverse | primary | text | 16.08 |
| ink-inverse | primary-hover | text | 11.56 |
| link | surface | text | 11.05 |
| link | surface-muted | text | 10.25 |
| link | brand-tint | text | 9.43 |
| brand | surface | text | 11.05 |
| brand | surface-muted | text | 10.25 |
| brand | brand-tint | text | 9.43 |
| disabled-ink | disabled-surface | text | 4.83 |
| error | surface | text | 6.57 |
| error | error-surface | text | 6.05 |
| warning | surface | text | 6.80 |
| warning | warning-surface | text | 6.42 |
| success | surface | text | 5.69 |
| success | success-surface | text | 5.40 |
| info | surface | text | 8.14 |
| info | info-surface | text | 7.42 |
| ink-inverse | navy-950 | text | 19.78 |
| line-strong | surface | ui | 3.74 |
| line-strong | surface-muted | ui | 3.47 |
| focus | surface | ui | 11.05 |
| focus | surface-muted | ui | 10.25 |
| focus-inverse | brand | ui | 11.05 |
| error | surface | ui | 6.57 |
| primary | surface | ui | 16.08 |
| primary | surface-muted | ui | 14.90 |
| surface | brand | ui | 11.05 |
| surface | navy-950 | ui | 19.78 |
| focus | surface | pair | 11.05 |

<!-- contrast:end -->

Where the less obvious rows are used: `brand | surface` is the text of the `inverse` button, of the current item of a
`standard` tab bar, of the text name (`Logo tone="dark"`), of the hero's second line and the colour of the search card's
location icon; `brand | surface-muted` the eyebrow of the features section; `link | brand-tint` a `ghost` button on
hover; `primary | surface-muted` the checked property type on the search card's track; `surface | navy-950` the outer
band of a control's focus on the navy filter bar of the workspace (the only dark surface that holds shared controls);
`surface | brand` the same band on the brand surface.

Pairs not to use:

- `primary` on `brand` (1.45:1, under 3:1): on the brand surface the action is the `inverse` button, never `primary`.
- `focus` alone on `navy-950` (1.79:1): the reason a control's focus carries the white band.
- The white logo on any light surface: a light surface shows the name 43Space as text.

Disabled controls are exempt from WCAG 1.4.3 and still get a pair at 4.5:1 above. The colours the owner named for the
workspace (the violet of the current tab, the "+" gradient, amber-700, the violet pill) are kept as they are and are not
pairs of the standard; the survey lists them.

## Type, radius, spacing, elevation, motion

- Fonts: Geist for text and Geist Mono for code, from `next/font/google` in `src/app/layout.tsx`, both with the subsets
  `latin` and `vietnamese` so that every Vietnamese character renders in the standard font. `src/app/global-error.tsx`
  keeps its fallback `Arial, Helvetica, sans-serif` (it renders without the root layout).
- Type scale: `text-caption`, `text-small`, `text-body`, `text-title`, `text-heading`, `text-display` (sizes above).
  Weights: body 400, labels and buttons 500 or 600, headings 600. Controls are 16px (`text-body`) below `sm` and
  `text-small` from `sm`.
- Radius: `rounded-control` for buttons, inputs, selects and pagination links; `rounded-card` for cards, alerts and
  dialogs; `rounded-pill` for badges and chips.
- Spacing: the base `--spacing` 0.25rem; the steps in use are 1, 2, 3, 4, 6, 8, 12 and 16. Page width `max-w-page`
  (72rem).
- Elevation: `shadow-raised` for dialogs and for a `Card` given `raised` (the search card and the illustrative card of the
  home page). Other cards are flat with a `line` border.
- Motion: every transition of the standard carries `motion-reduce:transition-none`. Nothing moves on hover: no lift, no
  translate, no scale, no rotation. The pending spinner keeps turning under reduced motion: it is the progress
  indicator, not a transition.

## States, focus, forced colours, targets, sticky parts

- States of every shared component: normal, hover, focus, disabled, pending (buttons), invalid and read-only (controls).
  Pending keeps the variant's colours with a spinner and `cursor-progress`; disabled takes the disabled look
  (`bg-disabled-surface`, `text-disabled-ink`, `cursor-not-allowed`). The two never look alike.
- Focus of buttons, links, cards, tabs, pagination links and the dialog's close button: a 2px solid outline on
  `:focus-visible`, offset 2px (tabs keep an inset outline), in `focus` on light surfaces or `focus-inverse` on the brand
  surface. These components sit on light or brand surfaces only: a button or a linked card is never placed on another
  dark surface.
- Focus of controls (`Input`, `Select`, `Textarea`, the boxes of `OtpInput`), on every `:focus`: the two-colour indicator
  `focus:outline-2 focus:outline-offset-0 focus:outline-focus focus:ring-4 focus:ring-surface`, valid or invalid. The
  outline draws a 2px green band next to the control and covers the inner half of the 4px white ring, so a 2px white band
  lies outside it: the green band reads on light surfaces, the white band on the navy filter bar and on the brand
  surface. The border is not part of the indicator (`focus:border-focus`, or `focus:border-error` on an invalid control).
- Never `outline-none` without one of these indicators, and never a focus made only of `ring` or `box-shadow`.
- Forced colours: in the normal mode no button variant changes its box size; `secondary` has its 1px border, `primary`,
  `ghost` and `inverse` carry `forced-colors:border`, so their edge shows in forced colours only. The ring of the control
  focus is dropped there and the outline stays, in the system colour. The brand logo swaps its white image for the name
  as text in forced colours.
- Targets: at least 24x24 CSS px for every target of a shared component, of the header and of the normalized surfaces,
  or one of the exceptions of WCAG 2.2 SC 2.5.8 (a link inside a line of text; a target whose 24px circle meets no other
  target). A checkbox or radio is measured with the label that encloses it. Buttons and `buttonClass` links at the
  default size are 44px high (`px-6 py-3` with the line of `text-small`), and every visible item of the site header is
  at least 44x44 below `sm`. A caller's padding override keeps the box it has today, never under 24px.
- Sticky parts: `globals.css` sets `scroll-padding-top: 5rem` on `html:has([data-site-header])` and
  `scroll-padding-bottom: 6rem` on `html:has([data-test-environment-notice])`, so a focused element scrolled into view
  clears the 4rem sticky header and the test banner at the bottom. The header puts `data-site-header` on its `<header>`,
  the banner `data-test-environment-notice` on its `<p>`.

## Survey

What the standard found in the code, recorded before any `.ts` or `.tsx` production file changed (sunvibe-ui
`256b431897`, the base of the change), and where each part stands at the head of the change. Every search runs over
`src` with ripgrep (the Grep tool, `head_limit: 0`), and drops every result whose file name ends in `.test.ts`,
`.test.tsx` or `.test-support.ts`. A folder is `src/app/<route group>` for a file under a route group of `src/app`,
`src/app` for any other file of `src/app`, `src/components/<folder>`, `src/features/<feature>`, and `src/<folder>`
for the rest. At the base the reviewers re-run them with `git grep -P` (hub plan, Task C1).

The searches:

- S-1, the palette: `\b(bg|text|border|ring|outline|from|via|to|fill|stroke|shadow|accent|decoration|placeholder|divide)-(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|navy)-\d{2,3}`; glob `*.{ts,tsx}`, output mode `count`; the matching lines per folder.
- S-2, the legacy gradient: `bg-brand-gradient`; glob `*.{ts,tsx}`, output mode `content` with line numbers.
- S-3, arbitrary colour values: `\[[^\]\s"']*(#[0-9A-Fa-f]{3,8}|rgba?\(|hsla?\()`; as S-2. It finds a hex, `rgb()`/`rgba()` or
  `hsl()`/`hsla()` colour anywhere inside a bracketed value.
- S-4, buttons made by a page: `<button\b`; glob `*.tsx`, output mode `content` with line numbers, the results under
  `src/components/` dropped.
- S-5, controls made by a page: `<(input|select|textarea)\b`; as S-4.
- S-6, notices made by a page: `role="(alert|status)"`; as S-4.
- S-7, pills and tabs made by a page: `rounded-full.*violet-|violet-.*rounded-full`; as S-4.
- S-8, the brand word: `Sunvibe`, case-insensitive, no glob, output mode `files_with_matches`.

Hex colours outside a class are no arbitrary value, so S-3 leaves them out: at the base these are only the SVG
attributes (`stopColor`, `fill`) of `src/features/auth/components/auth-illustration.tsx`, and the CSS values of
`src/app/globals.css`, which is not a `.ts` or `.tsx` file.

### S-1, the palette: matching lines per folder

| Folder | before, at 256b431897 |
|---|---|
| `src/app/(auth)` | 14 |
| `src/app/(marketing)` | 4 |
| `src/components/brand` | 2 |
| `src/components/layout` | 17 |
| `src/components/map` | 7 |
| `src/components/ui` | 38 |
| `src/features/auth` | 50 |
| `src/features/brokerage-agreement` | 148 |
| `src/features/inventory-intake` | 138 |
| `src/features/listing-publish` | 223 |
| `src/features/marketing` | 42 |
| `src/features/owner-intake` | 8 |
| `src/features/owner-leads` | 124 |
| `src/features/surveys` | 351 |
| `src/features/workspace` | 17 |
| lines, total | 1183 |
| files, total | 223 |

### S-2, the legacy gradient

| Folder | before, at 256b431897 |
|---|---|
| `src/components/layout` | 2 |
| `src/components/ui` | 1 |
| `src/features/auth` | 4 |
| `src/features/marketing` | 7 |
| `src/features/owner-leads` | 2 |
| `src/features/workspace` | 1 |
| lines, total | 17 |
| files, total | 15 |

| before, at 256b431897 | where it stands |
|---|---|
| `src/components/layout/not-found-panel.tsx:18` |  |
| `src/components/layout/site-footer.tsx:33` |  |
| `src/components/ui/button.tsx:10` |  |
| `src/features/auth/components/account-overview.tsx:92` |  |
| `src/features/auth/components/auth-card.tsx:13` |  |
| `src/features/auth/components/auth-header.tsx:16` |  |
| `src/features/auth/components/auth-mode.tsx:59` |  |
| `src/features/marketing/components/cta-section.tsx:7` |  |
| `src/features/marketing/components/features-section.tsx:30` |  |
| `src/features/marketing/components/hero-section.tsx:29` |  |
| `src/features/marketing/components/hero-section.tsx:35` |  |
| `src/features/marketing/components/hero-section.tsx:49` |  |
| `src/features/marketing/components/product-preview.tsx:59` |  |
| `src/features/marketing/components/search-hero.tsx:17` |  |
| `src/features/owner-leads/components/lead-asset.tsx:26` |  |
| `src/features/owner-leads/components/lead-history.tsx:27` |  |
| `src/features/workspace/components/workspace-account-card.tsx:21` |  |

### S-3, arbitrary colour values

| Folder | before, at 256b431897 |
|---|---|
| `src/features/auth` | 2 |
| `src/features/marketing` | 2 |
| lines, total | 4 |
| files, total | 3 |

| before, at 256b431897 | where it stands |
|---|---|
| `src/features/auth/components/auth-card.tsx:8` |  |
| `src/features/auth/components/auth-shell.tsx:21` |  |
| `src/features/marketing/components/hero-section.tsx:11` |  |
| `src/features/marketing/components/hero-section.tsx:23` |  |

### S-4, buttons made by a page (11 lines in 8 files at the base)

| before, at 256b431897 | where it stands |
|---|---|
| `src/features/auth/components/forgot-password-form.tsx:57` |  |
| `src/features/marketing/components/search-hero.tsx:103` |  |
| `src/features/owner-leads/components/copy-value.tsx:30` |  |
| `src/features/owner-leads/components/lead-actions-slot.tsx:98` |  |
| `src/features/owner-leads/components/lead-history.tsx:85` |  |
| `src/features/owner-leads/components/lead-history.tsx:145` |  |
| `src/features/surveys/components/checklist/evidence-review-list.tsx:46` |  |
| `src/features/surveys/components/checklist/photo-grid.tsx:41` |  |
| `src/features/workspace/components/workspace-shell.tsx:90` |  |
| `src/features/workspace/components/workspace-shell.tsx:119` |  |
| `src/features/workspace/components/workspace-shell.tsx:136` |  |

### S-5, controls made by a page (45 lines in 35 files at the base)

| before, at 256b431897 | where it stands |
|---|---|
| `src/features/auth/components/login-form.tsx:53` |  |
| `src/features/auth/components/phone-login-form.tsx:57` |  |
| `src/features/auth/components/sign-up-details-form.tsx:107` |  |
| `src/features/brokerage-agreement/components/activation-form.tsx:234` |  |
| `src/features/brokerage-agreement/components/activation-refusal-dialog.tsx:153` |  |
| `src/features/brokerage-agreement/components/agreement-filter-panel.tsx:53` |  |
| `src/features/brokerage-agreement/components/draft-edit-form.tsx:377` |  |
| `src/features/brokerage-agreement/components/owner-agreement-card.tsx:101` |  |
| `src/features/brokerage-agreement/components/termination-dialog.tsx:135` |  |
| `src/features/inventory-intake/components/selection-step.tsx:68` |  |
| `src/features/inventory-intake/components/target-step.tsx:70` |  |
| `src/features/listing-publish/components/archive-dialog.tsx:138` |  |
| `src/features/listing-publish/components/freshness-record-form.tsx:147` |  |
| `src/features/listing-publish/components/review-decision-form.tsx:168` |  |
| `src/features/listing-publish/components/review-decision-form.tsx:186` |  |
| `src/features/listing-publish/components/review-decision-form.tsx:241` |  |
| `src/features/listing-publish/components/review-decision-form.tsx:258` |  |
| `src/features/listing-publish/components/revision-features-section.tsx:32` |  |
| `src/features/listing-publish/components/revision-features-section.tsx:53` |  |
| `src/features/listing-publish/components/revision-terms-section.tsx:131` |  |
| `src/features/listing-publish/components/stop-reason-dialog.tsx:159` |  |
| `src/features/marketing/components/search-hero.tsx:30` |  |
| `src/features/marketing/components/search-hero.tsx:55` |  |
| `src/features/marketing/components/search-hero.tsx:73` |  |
| `src/features/marketing/components/search-hero.tsx:86` |  |
| `src/features/owner-intake/components/consent-field.tsx:21` |  |
| `src/features/owner-leads/components/bulk-assign-panel.tsx:35` |  |
| `src/features/owner-leads/components/duplicate-picker.tsx:164` |  |
| `src/features/owner-leads/components/duplicate-picker.tsx:182` |  |
| `src/features/owner-leads/components/lead-cards.tsx:42` |  |
| `src/features/owner-leads/components/lead-filters.tsx:208` |  |
| `src/features/owner-leads/components/lead-filters.tsx:219` |  |
| `src/features/owner-leads/components/lead-table.tsx:58` |  |
| `src/features/owner-leads/components/requirement-dialog.tsx:174` |  |
| `src/features/surveys/components/checklist/amenities-panel.tsx:74` |  |
| `src/features/surveys/components/checklist/decision-form.tsx:50` |  |
| `src/features/surveys/components/checklist/evidence-review-list.tsx:71` |  |
| `src/features/surveys/components/checklist/field-control.tsx:125` |  |
| `src/features/surveys/components/checklist/identification-panel.tsx:163` |  |
| `src/features/surveys/components/checklist/photo-upload-form.tsx:130` |  |
| `src/features/surveys/components/checklist/photo-upload-form.tsx:134` |  |
| `src/features/surveys/components/checklist/safety-panel.tsx:80` |  |
| `src/features/surveys/components/checklist/terms-panel.tsx:26` |  |
| `src/features/surveys/components/survey/book-dialog.tsx:224` |  |
| `src/features/surveys/components/survey/requalify-dialog.tsx:217` |  |

### S-6, notices made by a page (62 lines in 58 files at the base)

| before, at 256b431897 | where it stands |
|---|---|
| `src/features/auth/components/noscript-notice.tsx:7` |  |
| `src/features/auth/components/session-status-text.tsx:6` |  |
| `src/features/brokerage-agreement/components/agreement-detail-view.tsx:126` |  |
| `src/features/brokerage-agreement/components/agreement-history-section.tsx:108` |  |
| `src/features/brokerage-agreement/components/agreement-list-view.tsx:66` |  |
| `src/features/brokerage-agreement/components/eligibility-section.tsx:70` |  |
| `src/features/brokerage-agreement/components/owner-agreements-view.tsx:117` |  |
| `src/features/brokerage-agreement/components/survey-terms-panel.tsx:62` |  |
| `src/features/inventory-intake/components/case-detail.tsx:127` |  |
| `src/features/inventory-intake/components/case-list-view.tsx:90` |  |
| `src/features/inventory-intake/components/confirmation-flow.tsx:130` |  |
| `src/features/inventory-intake/components/confirmation-pending-item.tsx:212` |  |
| `src/features/inventory-intake/components/field-problem.tsx:12` |  |
| `src/features/inventory-intake/components/intake-page.tsx:216` |  |
| `src/features/inventory-intake/components/owner-check-panel.tsx:149` |  |
| `src/features/inventory-intake/components/owner-check-panel.tsx:219` |  |
| `src/features/inventory-intake/components/owner-code-panel.tsx:19` |  |
| `src/features/inventory-intake/components/owner-phrase-panel.tsx:19` |  |
| `src/features/inventory-intake/components/preview-step.tsx:106` |  |
| `src/features/listing-publish/components/agreement-listing-section.tsx:113` |  |
| `src/features/listing-publish/components/agreement-listing-section.tsx:121` |  |
| `src/features/listing-publish/components/earlier-listings-section.tsx:105` |  |
| `src/features/listing-publish/components/freshness-panel.tsx:100` |  |
| `src/features/listing-publish/components/listing-archive-section.tsx:130` |  |
| `src/features/listing-publish/components/listing-detail-view.tsx:117` |  |
| `src/features/listing-publish/components/listing-stop-section.tsx:182` |  |
| `src/features/listing-publish/components/live-difference-section.tsx:113` |  |
| `src/features/listing-publish/components/public-preview-section.tsx:88` |  |
| `src/features/listing-publish/components/publication-section.tsx:203` |  |
| `src/features/listing-publish/components/reconfirmation-list-view.tsx:60` |  |
| `src/features/listing-publish/components/review-queue-view.tsx:68` |  |
| `src/features/listing-publish/components/revision-decision-section.tsx:84` |  |
| `src/features/listing-publish/components/revision-panel.tsx:204` |  |
| `src/features/listing-publish/components/revision-review-view.tsx:413` |  |
| `src/features/listing-publish/components/revision-terms-section.tsx:91` |  |
| `src/features/listing-publish/components/takedown-mark-section.tsx:87` |  |
| `src/features/owner-intake/components/submit-success.tsx:48` |  |
| `src/features/owner-leads/components/assignee-picker.tsx:63` |  |
| `src/features/owner-leads/components/copy-value.tsx:45` |  |
| `src/features/owner-leads/components/lead-detail-view.tsx:45` |  |
| `src/features/owner-leads/components/lead-filters.tsx:135` |  |
| `src/features/owner-leads/components/lead-filters.tsx:167` |  |
| `src/features/owner-leads/components/lead-list-view.tsx:68` |  |
| `src/features/owner-leads/components/requirement-dialog.tsx:129` |  |
| `src/features/owner-leads/components/territories-view.tsx:321` |  |
| `src/features/surveys/components/checklist/checklist-page.tsx:109` |  |
| `src/features/surveys/components/checklist/checkpoint-view.tsx:63` |  |
| `src/features/surveys/components/checklist/decision-form.tsx:62` |  |
| `src/features/surveys/components/checklist/earlier-decisions.tsx:50` |  |
| `src/features/surveys/components/checklist/evidence-review-list.tsx:128` |  |
| `src/features/surveys/components/checklist/group-panel.tsx:155` |  |
| `src/features/surveys/components/checklist/photo-hold-controls.tsx:89` |  |
| `src/features/surveys/components/checklist/photos-panel.tsx:133` |  |
| `src/features/surveys/components/list-skeleton.tsx:9` |  |
| `src/features/surveys/components/survey/appointment-card.tsx:64` |  |
| `src/features/surveys/components/survey/change-dialog.tsx:152` |  |
| `src/features/surveys/components/survey/intake-dialog.tsx:98` |  |
| `src/features/surveys/components/survey/overlap-list.tsx:14` |  |
| `src/features/surveys/components/survey/overlap-warning.tsx:78` |  |
| `src/features/surveys/components/survey/overlap-warning.tsx:85` |  |
| `src/features/surveys/components/survey/survey-section.tsx:93` |  |
| `src/features/workspace/components/workspace-document.tsx:26` |  |

### S-7, pills and tabs made by a page (15 lines in 13 files at the base)

| before, at 256b431897 | where it stands |
|---|---|
| `src/features/inventory-intake/components/case-detail.tsx:55` |  |
| `src/features/inventory-intake/components/intake-page.tsx:66` |  |
| `src/features/marketing/components/cta-section.tsx:18` |  |
| `src/features/marketing/components/hero-section.tsx:28` |  |
| `src/features/marketing/components/hero-section.tsx:59` |  |
| `src/features/marketing/components/product-preview.tsx:40` |  |
| `src/features/marketing/components/product-preview.tsx:52` |  |
| `src/features/owner-leads/components/lead-asset.tsx:26` |  |
| `src/features/owner-leads/components/lead-detail-view.tsx:274` |  |
| `src/features/owner-leads/components/lead-history.tsx:27` |  |
| `src/features/surveys/components/checklist/checklist-page.tsx:42` |  |
| `src/features/surveys/components/checklist/group-nav.tsx:23` |  |
| `src/features/surveys/components/checklist/photo-upload-form.tsx:22` |  |
| `src/features/surveys/components/checklist/photo-upload-row.tsx:82` |  |
| `src/features/workspace/components/workspace-account-card.tsx:21` |  |

### S-8, the brand word (48 files at the base)

`src/app/globals.css` is listed from its text at the base: its comment "Sunvibe brand palette, sampled from
public/images/brand/sunvibe-logo.png" (line 15) was rewritten in the same commit that recorded this list, before the
search ran on the other 47 files, which were unchanged then.

- `src/api/generated/contract-source.json`
- `src/api/generated/schema.d.ts`
- `src/app/(auth)/login/page.tsx`
- `src/app/globals.css`
- `src/app/opengraph-image.alt.txt`
- `src/app/twitter-image.alt.txt`
- `src/components/brand/logo.tsx`
- `src/components/layout/site-footer.tsx`
- `src/config/env.ts`
- `src/config/navigation.ts`
- `src/config/production-site.ts`
- `src/config/security-headers.ts`
- `src/config/site.ts`
- `src/features/auth/components/account-overview.tsx`
- `src/features/auth/components/auth-illustration.tsx`
- `src/features/auth/components/noscript-notice.tsx`
- `src/features/auth/lib/auth-error-text.ts`
- `src/features/brokerage-agreement/components/activation-form.tsx`
- `src/features/brokerage-agreement/components/advertising-panel.tsx`
- `src/features/brokerage-agreement/components/agreement-detail-view.tsx`
- `src/features/brokerage-agreement/components/agreement-list.tsx`
- `src/features/brokerage-agreement/components/agreements-account-card.tsx`
- `src/features/brokerage-agreement/components/owner-agreements-view.tsx`
- `src/features/brokerage-agreement/components/termination-dialog.tsx`
- `src/features/brokerage-agreement/lib/activation-flow.ts`
- `src/features/brokerage-agreement/lib/activation-form.ts`
- `src/features/brokerage-agreement/lib/advertising-model.ts`
- `src/features/brokerage-agreement/lib/advertising-text.ts`
- `src/features/brokerage-agreement/lib/agreement-model.ts`
- `src/features/brokerage-agreement/lib/date-text.ts`
- `src/features/brokerage-agreement/lib/history-text.ts`
- `src/features/brokerage-agreement/lib/owner-agreements-model.ts`
- `src/features/brokerage-agreement/lib/owner-status-text.ts`
- `src/features/brokerage-agreement/lib/stop-model.ts`
- `src/features/brokerage-agreement/lib/stop-text.ts`
- `src/features/brokerage-agreement/lib/termination-form.ts`
- `src/features/brokerage-agreement/lib/terms-text.ts`
- `src/features/brokerage-agreement/types/index.ts`
- `src/features/inventory-intake/components/confirmations-account-card.tsx`
- `src/features/marketing/components/cta-section.tsx`
- `src/features/marketing/components/features-section.tsx`
- `src/features/marketing/components/product-preview.tsx`
- `src/features/owner-intake/schemas/owner-intake.schema.ts`
- `src/features/surveys/components/checklist/photo-viewer.tsx`
- `src/i18n/messages/en.json`
- `src/i18n/messages/vi.json`
- `src/lib/api/api-response.ts`
- `src/lib/api/http-client.ts`

