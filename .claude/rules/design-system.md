---
paths:
  - "src/**/*.tsx"
  - "src/**/*.css"
---
<!-- Generated from .cursor/rules/design-system.mdc by scripts/ai-config (sync); edit the source, then run sync. -->

Read `docs/design-system.md` before changing layouts, pages or shared UI components. The 43space identity of
2026-12-19 (prototype V9-19, hub docs/design/43space-editorial-v9-19-refactored.html) is the visual source of truth:
use its tokens, its components and the action gradient only as that document allows; add no other brand colour.
- Reuse the semantic tokens and shared components; `buttonClass` for links styled as buttons; extend a component's
  documented API when necessary.
- Keep the documented states, focus, contrast and responsive behavior; keep functional colours for states only.
- Do not add a success colour or icon that suggests a listing is verified.
- Add any new colour pair, size or component to the design system document and its tests in the same change.
  Follow the feature's ready brief for what a screen shows; preserve the workspace looks the owner decided.
