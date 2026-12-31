# Changelog

All notable changes to this project will be documented in this file.

## 0.5.4 — 2026-12-31

### 📦 Dependencies

- Upgrade eslint-config-typescript and json-schema-to-typescript to their latest majors (#1226)

  Upgrades `@williamthorsen/eslint-config-typescript` to 25.0.0 and `json-schema-to-typescript` to 18.3.0, and adapts the source to each new version. Applies the autofix of the newly enabled `no-unnecessary-type-annotations` rule, which removes redundant type annotations across the packages, and removes a compile option that `json-schema-to-typescript` 18 dropped while leaving memex's generated types unchanged.

## 0.5.3 — 2026-12-08

### ♻️ Refactoring

- Brings the code into line with the new lint findings by folding optional positional parameters of internal functions and test helpers into options objects, replacing `String#match` with `RegExp#exec`, and passing `error` instead of the deprecated `message` to a zod refinement. (#1049)

## 0.5.2 — 2026-11-22

### 📦 Dependencies

- Upgrade toolbelt packages (#996)

  Upgrades the `@williamthorsen/toolbelt.*` entries in the `pnpm-workspace.yaml` catalog to their latest versions and imports each symbol that the new releases promoted out of the `/candidate` subpath from its package root. It also corrects the toolbelt imports in the kit-testing example of ReadyUp's `authoring-kits.md` guide.

## 0.5.1 — 2026-11-16

### 🐛 Bug fixes

- Fixes the issue that `--version` reported a failure to resolve the CLI's own version as a usage error and exited 2, rather than exiting 1, the exit code that the help gives for an internal error. (#943)

## 0.5.0 — 2026-11-15

### 🎉 Features

- Adds an `output` option to `overlay()` that receives chezmoi's apply output and the stdout and stderr of `run_` scripts, defaulting to `process.stderr` and accepting a stream without a file descriptor, such as a `PassThrough`, which overlay leaves open. (#874)
- Changes the `overlay` CLI to write a handled error to stderr as `overlay: <message>` rather than as the JSON object `{"error":"<message>"}`, with or without `--json`, and still exits 2. (#878)
- 🚨 **Breaking:** Replaces the `--verify`, `--create`, and `--force` flags of `overlay` with the `verify`, `create`, and `force` subcommands, each of which takes the same `<source-dir> [target-dir]` operands and `--json` and prints its own usage under `--help`. (#879)
- Adds a `--version` option to `overlay`, which prints the installed package version. (#879)

### 🐛 Bug fixes

- Fixes the issue that an installed `thor-chrome`, `thor-demo`, `thor-git`, `thor-jira`, `thor-node`, `thor-npm`, `thor-repo`, `thor-secret`, or `overlay` reported an unanticipated error as `<bin>: failed to load: <message>` without stack frames, and now prints `<bin>: internal error: <message>` with the stack frames. (#876)
- Fixes the issue that `overlay` and `thor-repo` printed their build-first message whenever any module imported by the built entry failed to resolve, and now print it only when the build output itself is missing. (#876)
- Fixes the issue that the `overlay` CLI reported an unanticipated error, which is a bug in overlay, with the JSON error and exit code 2 that it uses for a rejected argument or a missing or outdated chezmoi, rather than as an internal error with exit code 1. (#877)

### ♻️ Refactoring

- Adds a `runner` field to `ChezmoiContext`, which `overlay` sets to `chezmoiRunner` and which `assertChezmoiVersion`, `readStatus`, and the create and force modes now call, so that the unit tests can build a context with the fake runner in `test-utils/fake-runner.ts` in place of the spies on `run-chezmoi.ts` and the `chezmoi-mocks.ts` helper. (#871)
- Adds `readPartitionedStatus` to `packages/overlay/src/modes/entry-outcomes.ts` and replaces the read, parse, and partition expression that `runCreate`, `runForce`, and `runVerify` each repeated with a call to it. (#872)

### 🧪 Tests

- Moves the baseline `OverlayResult` that three overlay test files each declared into `buildOverlayResult` in `test-utils/overlay-result.ts`, which returns a converged verify result and applies any overrides given to it. (#881)

### 📚 Documentation

- Adds a one-line doc description to each of the five helper functions in `overlay` that did not have one. (#880)

## 0.4.7 — 2026-11-12

### Notes

- Forced version bump.

## 0.4.6 — 2026-10-26

### 📦 Dependencies

- Upgrades `vitest` and `@vitest/coverage-v8` from 4.1.12 to 5.0.5, and declares Vitest 5's required `vite` peer at 8.3.5 through the catalog in every workspace. (#632)

## 0.4.5 — 2026-10-17

### 📦 Dependencies

- Adds `vitest`, `@vitest/coverage-v8`, `typescript`, and `@williamthorsen/nmr` to the workspace catalog at the versions that the root `package.json` pinned, switches the root to `catalog:` for them, and declares `vitest` as a `catalog:` dev dependency in every package, plus `typescript` and `@williamthorsen/nmr` in `readyup`. (#602)

## 0.4.4 — 2026-10-07

### 📚 Documentation

- Adds `CHANGELOG.md` and `.meta/changelog.json` to the `files` field of `overlay` and `readyup`, so that each published npm package includes its release history in readable and machine-readable form. (#504)

## 0.4.3 — 2026-09-17

### 🧪 Tests

- Move every hand-rolled temp-directory fixture onto createTempTree (#480)

  - Moves the twenty-six readyup and overlay suites that still built a temporary directory of their own onto `createTempTree` from `@williamthorsen/toolbelt.testing`, with `pointCwdAt` for the suites that move the working directory, leaving the repo one temporary-directory idiom rather than two.
  - Fixes four suites whose scratch directory took a name fixed for the whole file, so a crashed run left a directory that the next run reused rather than replaced, three of them inside `packages/readyup` and covered by no `.gitignore` entry.

## 0.4.2 — 2026-09-08

### 📦 Dependencies

- Upgrade all dependencies and clear the resulting lint and test failures (#447)

  - Upgrades every dependency to its latest version and edits source and tests across `compositor`, `overlay`, and `readyup` to match.
  - Moves the `Workspace` interface into `buildWorkspaceFromPackageJson.ts`, clearing a type-only cycle violation.
  - Documents in ReadyUp's README that each published schema document names its payload under `$defs` behind a root `$ref`, and that `schemaVersion` governs the payload's fields rather than the document's rendering.

  Migration: Where code reads `required` or `properties` off a document published under `readyup/schemas`, follow the root `$ref` into `$defs` instead, or read the document through a JSON Schema validator.

## 0.4.1 — 2026-08-30

### ♻️ Refactoring

- Source pluralize from toolbelt.strings and delete the local copies (#429)

  Replaces the repo's copies of `pluralize` and `pluralizeWithCount` with the same functions from `@williamthorsen/toolbelt.strings`.

## 0.4.0 — 2026-08-26

### 🎉 Features

- Expose a mode-aware outcome label for rendering OverlayResult previews (#405)

  Fixes an issue where an overlay run gave no sign whether it had previewed or applied. `overlay --verify` described drift in the same words an applied run used, so a read-only run read as though it had written the files, and a differing file came with no route to `--force`. Verify now reports what it would do, and offers the route.

  Adds `describeOutcome`, the same wording as a published export, so a consumer composing its own report from an `OverlayResult` draws the preview-versus-applied distinction rather than re-deriving it.

- 🚨 **Breaking:** Rename ScriptsSummary.ran to ranCount (#419)

  Renames the `ran` field of `OverlayResult.scripts` to `ranCount` for clarity.

  Migration: Consumers reading `scripts.ran`, whether from `--json` output or from the `overlay()` return value, read `scripts.ranCount` instead.

### ♻️ Refactoring

- Rename buildEntries to entry-outcomes and cover it and pluralize directly (#409)

  Renames overlay's `buildEntries.ts` to `entry-outcomes.ts` to align with naming conventions. Adds tests for that file and for `pluralize.ts`.

- Conform overlay's names and doc descriptions to the repo conventions (#414)

  Renames `runChezmoi.ts` to `run-chezmoi.ts` and `pendingScripts` to `pendingScriptCount` to align with repo naming conventions. Also revises function descriptions to conform to house style.

### 📚 Documentation

- Apply the comment and plain-speech standard across the overlay package (#417)

  Applies the comment and plain-speech standard to `packages/overlay`, including its README, source comments, and user-facing error messages.

  Also corrects an error message in overlay's launcher, naming `nmr build` as the command to run when the build is missing.

## 0.3.6 — 2026-08-25

### ♻️ Refactoring

- Adopt region folds for module-level helpers (#400)

  Adopts the repo's declaration-order and naming conventions throughout `packages/overlay/src/`. Also deduplicates the chezmoi stubs.

## 0.3.5 — 2026-08-15

### ♻️ Refactoring

- Adopt toolbelt.errors for error-message extraction and cause-chaining (#296)

  Consolidates error-message extraction across the workspace on `@williamthorsen/toolbelt.errors`, replacing the helper `overlay` and `readyup` had each defined for itself along with every inline copy of the same idiom. Failures that wrap a cause now chain through the same library, and lint fails on the inline idiom, naming `describeError` as its replacement. A `catalog:` block in `pnpm-workspace.yaml` becomes the single declaration site for every version more than one manifest declares.

- Regroup overlay's src by role and extend the layout guards (#299)

  Regroups overlay's `src/` root by role. `formatReport.ts` and `formatJsonError.ts` move into a new `reporting/`, `types.ts` into `modes/`, and `utils/pluralize.ts` into `portable/`; `index.ts` and `overlay.ts` stay behind, naming the package rather than a role within it.

  Separately, eslint now rejects a module at the root of overlay's or compositor's `src/`, and the rule barring a `utils` directory widens from readyup alone to every package.

- Adopt toolbelt's captureError and retire every local capture helper (#324)

  Adopts `captureError` from `@williamthorsen/toolbelt.testing` as the standard way to capture an error in tests across the repo, replacing the hand-rolled error-capture helpers.

### 🧪 Tests

- Adopt toolbelt's captureStdio and retire local stdio capture (#326)

  Retires the local `capturedStdio.ts` (and its hand-rolled variants) in favor of `captureStdio` from `@williamthorsen/toolbelt.testing`. Capture is now a `using` declaration per test rather than a `beforeEach` registered for the whole suite.

## 0.3.4 — 2026-08-08

### 🐛 Bug fixes

- Read package versions at run time instead of generating them (#275)

  Fixes an issue where `readyup` and `compositor` could keep reporting an old version after a bump, which also left readyup's warnings about mismatched versions wrong. A fresh install or rebuild is no longer required.

## 0.3.3 — 2026-08-08

### 🐛 Bug fixes

- Name the flag at fault when arguments are rejected (#257)

  Fixes an issue where overlay rejected a command line without naming the flag at fault, whether the flag was unrecognized or was given a value it does not take, and offered advice about passing positional arguments that does not apply to overlay. A single letter written in long form, such as `--h`, is now reported as unrecognized rather than read as the short flag `-h`.

## 0.3.2 — 2026-08-05

### ⚙️ Tooling

- Upgrade nmr, release-kit, and v11y-check (#193)

  Upgrades several dependencies, notably `nmr` to 0.24. That upgrade changes Vitest configuration so that test suites are selected by a tier ("unit", "tool", "localhost", and "remote") corresponding to the services they use. `nmr test:unit` and `nmr test:tool` each run one of these; `nmr test:all` runs every suite. `nmr test:integration` no longer exists, and no tests carry the `.int.` infix. The upgraded `nmr` includes a caching feature that skips checks that already succeeded against an identical working tree.

## 0.3.1 — 2026-08-01

### ⚙️ Tooling

- Migrate to nmr 0.21.0 and the Vitest projects model (#150)

  `nmr test` no longer runs integration tests, and `nmr test:integration` now runs them on their own. Which suite a test file belongs to is decided by its filename suffix: integration tests carry `.int.test.ts`, and a file with any other suffix, or none, is a unit test. Working in this repo now requires Node 24.16.0 or later.

- Enable the Vitest lint plugin and absorb its autofix fallout (#160)

  Adds Vitest-aware lint rules for test files. Errors surfaced by the new rules but not yet addressed have been downgraded to warnings until they can be fixed.

## 0.3.0 — 2026-07-24

### 🪦 Removed

- 🚨 **Breaking:** Require Node 24 and compile at ES2025 (#129)

  `readyup` and `@williamthorsen/overlay` now require Node 24 or later; neither installs or runs on Node 20 or Node 22, which they previously supported. Node 22 is dropped ahead of its April 2027 end of maintenance. Kit authors should rerun `rdy compile` after upgrading, and the resulting kits require Node 24 as well.

### ⚙️ Tooling

- Migrate build to nmr-compile and drop config/build.ts (#105)

  Build maintenance for the monorepo's packages now comes from the shared `@williamthorsen/nmr` toolchain instead of a build script kept inside this repo. The build output and the published packages are unchanged.

### 📦 Dependencies

- Upgrade to TypeScript 6 and migrate to typed ESLint configs (#117)

  Upgrades to the TypeScript 6 and ESLint 10 toolchain.

## 0.2.0 — 2026-06-04

### 🎉 Features

- Add chezmoi-backed overlay CLI with verify/create/force modes (#96)

  Adds `overlay`, a command-line tool (installable as `@williamthorsen/overlay`) that brings a target directory into line with a directory of canonical scaffolding files — adding what's missing, removing what's been marked for deletion, and running any normalization steps. Three modes set how much it will change: `--verify` (the default) reports what's out of sync without touching anything; `--create` brings everything into line except files you've changed locally, which it will not overwrite; and `--force` brings everything into line and overwrites your local changes too. The same behavior is also available as a typed function for use from other TypeScript code.

### ⚙️ Tooling

- Enable public npm publishing for the scoped package (#101)

  Releases of `@williamthorsen/overlay` now publish publicly to npm instead of as a restricted, private package.

<!-- Generated by release-kit. Do not edit this file. Use .meta/changelog-overrides.json to override entries. -->
