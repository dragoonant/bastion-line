# Bastion Line STATUS

**Rewrite this file at the end of every milestone; do not append.** `ls` every path before claiming it exists.

**As of:** 2026-12-18 | **Milestone:** M0 scaffold | **Last commit:** see `git log -1`

## What works now
| Area | State | Evidence |
|---|---|---|
| Engine | stub only (`ENGINE_VERSION`) | `npm test` 1 test, no sim yet |
| Client | title screen stub ("BASTION LINE", "build ok") | `tests/e2e/smoke.spec.ts` |
| Save/Continue (rule 22) | no | not started |
| Rules 24-27 | 24 yes (base.css, selectstart/contextmenu); 25-27 no | e2e smoke checks user-select |
| AI | none | n/a |
| Art | none wired | art pipeline in `art/` |
| Audio | none | n/a |

## Gates (run before every commit)
`npm run typecheck` | `npm test` | `npm run validate:data` | `npm run sim` | `npm run e2e` (smoke only)

## Open
| Item | Owner of the decision | Default in use |
|---|---|---|
| Engine, spec, card data, match server | later milestones | stubs print "not implemented yet" |

## Known failing (left alone on purpose)
None.

## Next
1. Write `docs/spec/10-rules.md` and the real-time engine behind the frozen contract in `CLAUDE.md`.
