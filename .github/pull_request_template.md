## What and why
Feature / fix:
Brief / spec / plan / FE handoff: sunvibe-hub/docs/features/<module>/<feature>/ (brief/, impl/)
Related PR (other repo):
FE tool for this run (Cursor / Claude Code; a switch had a checkpoint):

## Checklist
- [ ] npm run lint, typecheck, test and build pass locally
- [ ] Client generated from the committed contract of the handoff (FE-only change on the existing API: the committed
      contract) with npm run gen:api; npm run check:api-client passes
- [ ] E2E suites named in the plan pass with no skipped spec; the `E2E evidence:` line each run ends with (it names the
      UI and server commits), or "not run" and why:
- [ ] Independent review (hub docs/setup/checklists/fe-review.md, ui-ux-review.md for pages) without open
      Blocker/Major; security review (security-review.md) by the triggers in hub docs/setup/AI_FLOW.md section 8
      (auth, users, ownership, roles, money, uploads, personal data)
- [ ] /update-docs run and hub docs PR opened

## Gate
<!-- Fill before the merge into main, which is a public release (Vercel). -->
Gate: 3 (frontend PR) | none, because:
By: owner, YYYY-MM-DD: "<the owner's words>" | Claude under <DEL-n or dated owner decision>, YYYY-MM-DD | not passed yet
Head approved (full SHA):

## Review
<!-- Fields: hub docs/setup/AI_FLOW.md section 8. An AI review is not the gate. In a public repository, name an unfixed
     security finding only in the hub. -->
Reviews (each reviewer, date, head SHA it read):
Not to be reported, as told to the reviewers (or "none"):
Findings per severity; each Blocker and Major in one line with the commit that fixed it:
Listed by the reviewers as not checked:
Commits after the reviewed head ("none", or what they change and whether they were reviewed again):
