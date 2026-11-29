# Development verification profiles

Normal `npm.cmd run build` now uses **Targeted** by default. All existing tests remain present; no source assertions were disabled by blanket filtering. Build preparation (source repairs, RDF seed generation, MapLibre assets, EURIO SEF generation) is shared by all profiles, followed by exactly one selected test gate and the actual Next.js production build. Next.js performs its usual TypeScript/build checks. The patch installer also explicitly regenerates the RDF assets, generates route types and runs `tsc --noEmit` before invoking the selected build profile; it does not run a duplicate standalone regression gate.

| Command | Profile |
|---|---|
| `npm.cmd run build` | Targeted (unless MAESTRO_VERIFICATION is explicitly set) |
| `npm.cmd run build:fast` | Fast: no regression suite |
| `npm.cmd run build:targeted` | Targeted: critical invariants + active subsystem |
| `npm.cmd run build:full` | Full: all tests exactly once in prebuild |
| `npm.cmd test` | Full tests only, regardless of build profile |
| `npm.cmd run test:targeted` | Targeted tests only |

All test commands regenerate RDF seed assets before the static checks. Python static checks are still optional when Python is not installed, as in the original runner. Fast skips them along with the Node/TS regression suite. A misspelled profile fails closed. The Targeted selection is explicit in `tools/verification-profile.mjs`, with core ownership/approval/cancellation/seeding/furniture invariants and the active Tensor compiler/registry/executor/synset subsystem. It is not an automatic dependency-coverage or Git-diff claim. Later patches can update the active list or provide additional exact discovered test paths (relative to `tests/`) using a JSON array in `MAESTRO_TARGET_TESTS`. Additional tests cannot remove the core suite. Full still discovers every test file.

PowerShell patch installers support `-Verification Fast`, `-Verification Targeted` (default), and `-Verification Full`. All profiles retain archive and changed-file baseline hashes, source backups, exit-code checks, seed generation, route generation, TypeScript verification and a production build. On failure they restore source files changed by the invocation, including when the selected tests fail. Generated caches/assets may require regeneration after rollback. Re-running an already installed patch still executes the selected verification gates. The environment override is scoped to the installer invocation and restored afterwards.

Use Full periodically and for Stage 6; use Targeted for ordinary builds. Consolidation of historical brittle tests is a separate task, not performed in this patch. Existing CI configuration is not changed by this patch.
