---
paths:
  - "src/**/*.tsx"
  - "src/**/*.css"
---
<!-- Generated from .cursor/rules/design-system.mdc by scripts/ai-config (sync); edit the source, then run sync. -->
Read `docs/design-system.md` from the UI foundation on `staging` before changing layouts, pages or shared UI components. Apply it to the public listing detail, home listing cards, contact, report and photo UI as those features are built.

- Reuse the semantic tokens and shared components. Use `buttonClass` for links styled as buttons. Use the existing component variants and extend their documented API when necessary.
- Follow the documented state, focus, contrast and responsive behavior. Avoid adding a success colour or icon that suggests a listing is verified.
- Add any new colour pair, size or component to the design system document and update the corresponding tests in the same change. Follow the feature's ready brief where it specifies the appearance, and preserve the workspace appearance specified by the owner's decisions.
