# Changelog

All notable changes to this project will be documented in this file.

## 0.48.1 — 2026-12-31

### 📦 Dependencies

- Upgrade eslint-config-typescript and json-schema-to-typescript to their latest majors (#1226)

  Upgrades `@williamthorsen/eslint-config-typescript` to 25.0.0 and `json-schema-to-typescript` to 18.3.0, and adapts the source to each new version. Applies the autofix of the newly enabled `no-unnecessary-type-annotations` rule, which removes redundant type annotations across the packages, and removes a compile option that `json-schema-to-typescript` 18 dropped while leaving memex's generated types unchanged.

## 0.48.0 — 2026-12-28

### 🎉 Features

- Add the memex record-store library (#1165)

  Adds the first implementation of `@williamthorsen/memex`, which previously did not export anything, with `openStores` to load stores of linked records from a directory or from git, validation of every record against the JSON Schemas that the package ships, and writes that create, update, and supersede a record only when it is valid, and leaves out the CLI that the package's design describes.

### 📦 Dependencies

- Upgrade @vitest/eslint-plugin and split the bundled-kits fixture (#1160)

  Upgrades `@vitest/eslint-plugin` to 1.6.29 and restructures a fixture in readyup's bundled-kits test, which the new release's `no-test-return-statement` rule wrongly reports as a test body that returns a value.

## 0.47.5 — 2026-12-25

### 🐛 Bug fixes

- Upgrade the lint packages, and raise the Node floors that their new rule reports (#1153)

  Raises the declared Node floor of `@williamthorsen/demo-tools` to 24.10.0 and of `@williamthorsen/nodejs-tools` and `@williamthorsen/repo-tools` to 24.8.0, the first releases that provide the Node APIs that each package calls. Also upgrades the repository's lint packages, among them `@williamthorsen/eslint-config-typescript` 24, whose `n/no-unsupported-features/node-builtins` rule reported the mismatches.

## 0.47.4 — 2026-12-22

### ♻️ Refactoring

- Replaces numeric escapes such as `\u{1B}` in string literals with constants named for their Unicode characters, such as `ESC` and `BOX_HEAVY_HORIZONTAL`, and adds ReadyUp's `test-utils/glyphs.ts`, from which its tests import theirs. (#1114)

## 0.47.3 — 2026-12-08

### ♻️ Refactoring

- Brings the code into line with the new lint findings by folding optional positional parameters of internal functions and test helpers into options objects, replacing `String#match` with `RegExp#exec`, and passing `error` instead of the deprecated `message` to a zod refinement. (#1049)

### 📚 Documentation

- Corrects the kit-testing example in ReadyUp's `docs/authoring-kits.md`, which imported `createTempTree` and `pointCwdAt` from subpaths that do not export them in the upgraded toolbelt releases. (#996)

## 0.47.2 — 2026-11-18

### 📦 Dependencies

- Remove the unused @arethetypeswrong/cli and zod root devDependencies (#993)

  Removes the `@arethetypeswrong/cli` and `zod` devDependencies from the root `package.json`, because nothing at the root uses either, and drops from `pnpm-lock.yaml` the packages that only they required.

## 0.47.1 — 2026-11-17

### 🐛 Bug fixes

- Fixes the issue that `readTsconfigChain` and `readTsconfigLanguageLevel` in `readyup/check-utils` accepted a tsconfig with syntax errors, such as a truncated file, and returned a chain built from what the parser recovered rather than `undefined`, or judged such a parent as a real config rather than listing it in `unresolvedExtends`. (#959)

## 0.47.0 — 2026-11-16

### 🎉 Features

- Maps Node 26 to `es2025` in `esYearForNodeMajor`, which previously returned `undefined` for it, because Node 26 does not implement ES2026 in full. (#901)
- Adds `makeTsconfigChainEntry` to `readyup/testing`, which builds a `TsconfigChainEntry` for a kit test, fills each field left out by the caller, and derives `compilerOptions` from `config` as `readTsconfigChain` does unless the caller overrides it. (#948)

### 🐛 Bug fixes

- Fixes the issue that `rdy compile --json` left out the warning about an existing `.readyup/manifest.json` that could not be read, and that a single-file compile printed that warning twice; `rdy compile` now raises it once, as the `manifest-unreadable` warning that `rdy run` also raises. (#899)

### ♻️ Refactoring

- Moves the writing of `rdy verify` output into `verifyCommand`, which writes the `VerifyEvent`s that `verifyManifest` and `verifyRecursive` now yield, and leaves human output, `--json` output, and exit codes unchanged. (#900)
- Moves each module's unexported functions, unchanged, into a name-sorted `// region | Helpers` block at the end of the module. (#908)

## 0.46.3 — 2026-11-15

### 🐛 Bug fixes

- Fixes the issue that `rdy` printed the Node 26 deprecation warning DEP0205 to stderr on every run, by registering its resolver hook with `module.registerHooks()` instead of the deprecated `module.register()`. (#859)

### ⚙️ Tooling

- Stops tracking readyup's `presentation/deck.js` bundle and runs `config/buildDeck.ts` from the package's `prepare` script and a new `build:post` script, which write the bundle in a fresh checkout and after every `build`, so that a dependency upgrade no longer leaves a stale committed bundle that the freshness test fails on. (#898)

## 0.46.2 — 2026-11-12

### ♻️ Refactoring

- Moves the shared kit-row and hint builders out of `formatList.ts` into `list-rows.ts`, and the repo-wide list views and `resolveCompiledStyle` into `recursive-views.ts`, so that `formatList.ts` passes the `max-lines` rule without its `eslint-disable` directive. (#834)

### ⚙️ Tooling

- Suppresses ESLint's `max-lines` rule in `packages/readyup/src/list/formatList.ts` with a file-level `eslint-disable` directive. (#833)

### 📦 Dependencies

- Upgrades `@williamthorsen/toolbelt.terminal` from 0.3.0 to 0.3.1, and makes readyup's `build:deck` resolve `node:util` to a module that exports `strip-ansi` as `stripVTControlCharacters`, because the browser bundle cannot otherwise resolve the `node:util` import added by the new `cli-truncate` version. (#832)

## 0.46.1 — 2026-11-12

### Notes

- Forced version bump.

## 0.46.0 — 2026-11-12

### 🎉 Features

- Moves the hint that `rdy list` prints for a config that it cannot load to the end of the `Warning:` line, the position at which every other warning prints its remedy, instead of a separate line below the warning. (#797)
- Changes how `rdy` and `rdy help` choose a "Did you mean" suggestion: An abbreviation of a command or help topic now wins over a candidate fewer edits away, and a typo match now requires fewer edits than the word has characters, so `rdy ls` no longer suggests `rdy list`. (#803)

### 🐛 Bug fixes

- Fixes the issue that `readFile` and the check utilities built on it, such as `fileContains`, `fileDoesNotContain`, `fileMatchesHash`, `readJsonFile`, and `readPackageJson`, threw `EISDIR` for a path that names a directory, a symlink to a directory, or a submodule gitlink, rather than treating the path as missing. (#750)
- Fixes the issue that `rdy compile --recursive` did not write a failed project's hint, such as the install command for an unresolved package, beneath its error line as a single-project compile does. (#769)
- Fixes the issue that `rdy compile` showed a path outside the working directory as a `..` chain, and an output directory equal to it as `.`, in a single-file compile's result line, its inlined-JSON and unrecorded-bundle warnings, and its `cannot remove` error, which now show that path in absolute form. (#773)
- Fixes the issue that `rdy run --sources` reported an unreadable or invalid manifest in an installed npm source as `rdy: internal error:` with stack frames, and as code `internal` under `--json`, rather than as a config error. (#792)
- Fixes the issue that `rdy init --style=` and `rdy help --style=` ran as though the flag were valid, rather than exiting with code 2 and the message `--style requires a value`, as the other `rdy` commands did. (#793)
- Fixes the issue that `rdy` reported missing build output and advised running `nmr build` when the build was present and one of its imports failed to resolve, and changes the advice for a build that is actually missing to reinstalling the package. (#804)

### ♻️ Refactoring

- Replaces the private `isFile` copy in `tsconfig.ts` with the `isRegularFile` helper from `filesystem.ts`, which `readFile` now uses for its check. (#750)
- Moves the duplicated `git rev-list --count --left-right` call and its output parsing from `compareLocalRefs` and `compareRefToRemote` into a shared internal `countAheadBehind` function. (#751)
- Injects a `Git` adapter, declared in `run-git.ts` with a `realGit` implementation, into the ref comparisons, the repo predicates, and the tracked-files and foreign-paths listers, and injects the comparisons and the listers into the sync-check factories and `readTrackedSources`, so that the tests use the shared `createFakeGit` fake instead of mocking modules by path. (#752)
- Splits `pnpmWorkspaceYaml.ts` into `findPnpmCatalogVersion.ts` and `readPnpmWorkspacePackages.ts`, with their shared line scanners in `yaml-line-scanners.ts`, and corrects the descriptions that overstated what the workspace-packages reader rejects. (#753)
- Changes `readPnpmWorkspacePackages` and the workspace pattern resolvers in `readyup`'s `workspaces.ts` to return `undefined` rather than `null` for an absent value. (#754)
- Brings the source modules and unit tests of `check-utils` into line with the declaration-order rule by alphabetizing their helpers and wrapping the helpers of `git/compare-local-refs.ts`, `git/compare-ref-to-remote.ts`, and `git/factories.ts` in a `// region | Helpers` block. (#755)
- Moves the stderr write of readyup's compile warnings from the three producers into their callers, which separates computing a warning from presenting it, and renames the producers to `listDirectoryDependenceWarnings`, `listInlinedJsonWarnings`, and `listUnrecordedBundleWarnings`. (#768)
- Extracts the per-kit compile step that `compileSingle` and `compileSource` each ran (the drift gate, the compile, the result line, the warnings, and the manifest entry) into `compileKit`, so that a change to that step is made in one place. (#770)
- Extracts the per-kit compile step of `rdy compile` into `compileKit`, which the single-file and the project compile now share, and limits each error catch to the call whose failure it reports, so that an internal error raised while recording a kit's source closure reaches the command as an internal error rather than as a `Cannot write manifest` config error or a kit that failed to compile. (#770)
- Moves the JSON-projection modules and their unit tests from `src/compile/` to `src/json-projection/` and repoints every importer, so that the compile directory contains only compilation code. (#774)
- Renames the `json`, `force`, `skipManifest`, and `writesManifest` booleans in `packages/readyup/src/compile/` to `isJson`, `shouldForce`, `shouldSkipManifest`, and `doesWriteManifest`, the prefixed forms that the "Boolean naming" convention requires. (#778)
- Reorders the declarations in `readyup`'s `src/compile` modules, including `test-utils`, so that each module's exported tier comes first in the order that the declaration-order rule sets, and alphabetizes each module's Helpers region without changing any declaration body. (#779)
- Adds a `VerifyDependencies` parameter to `verifyCommand` and its helpers and a `RebuildDependencies` parameter to `checkRebuild`, each defaulting to the real modules, so that the unit tests pass fakes from `createVerifyFakes` instead of mocking readyup's own modules by path. (#795)
- Changes `rdy list`'s listing modes and the helpers that they call, including project discovery, to pass their warnings to their callers instead of writing them to stderr, which leaves `listCommand` and the `rdy compile --recursive` and `rdy verify --recursive` sweeps to write them. (#797)
- Moves the authenticated manifest fetch and its `config`-error diagnosis, which `collectRemoteKits` and `expandRepository` each repeated, into the new `loadRemoteSourceManifest` in `src/remote/`. (#798)
- Makes `parseFromValue` throw an `InvalidFromValueError` for a rejected value and makes its callers reclassify only that error as a usage or config error, so that a defect in the parser propagates unchanged instead of `rdy` reporting it as a malformed `--from` value or `sources` entry. (#799)
- Renames readyup's `errors/error-handling.ts`, `errors/parse-args-error.ts`, `init/scaffold.ts`, and `verify/remedies.ts` to `extractHint.ts`, `translateParseArgsError.ts`, `scaffoldConfig.ts`, and `resolveRemedies.ts`, the names of the functions that they export. (#800)
- Renames the internal booleans in `readyup` outside `src/compile`, among them `json`, `force`, `rebuild`, and `showChecks`, with an `is` or `should` prefix to follow the boolean-naming convention. (#801)

### 🧪 Tests

- Replaces the copies of `compile`, `compileForPayload`, the compile-result builder, and the manifest reader in the prune and recursive `compileCommand` tests with shared helpers, adding `compileForPayload` to `compile-runners.ts` and `readTreeManifest` to `compile/test-utils/`. (#766)
- Adds `buildCompileResult` to `compile-result-fixtures.ts`, a `compileConfig` stand-in that writes a bundle to the output path and returns that bundle's real hash and the source's real path. (#766)
- Rewrites the `compileCommand` and `compileKit` unit tests to build a temporary tree and mock only `compileConfig`, replacing the shared header of mocks of `node:fs`, picomatch, `loadConfig`, `readManifest`, `writeManifest`, `checkDrift`, and `listUnrecordedBundleWarnings`, and to assert on the files that the command writes in the tree. (#771)
- Removes the `node:perf_hooks` import of `performance` from `runRdy.ts`, so that the module reads the global `performance` that Vitest fake timers replace, which stops `route.styleSelection.unit.test.ts` from failing when its two runs report different durations. (#777)
- Adds a `runRdy` test that fakes only `performance`, advances the clock by 25 ms inside a check, and expects 25 as the `durationMs` of both the check and the report, which fails if `runRdy` measures time on the real clock again. (#777)
- Moves the module-level helpers in `readyup`'s compile test files below their `describe` blocks and into an alphabetized `// region | Helpers` block. (#779)
- Moves the readyup test suites that still built temporary directories with `mkdtempSync` onto `createTempTree` fixtures, and replaces their suite-wide `process.chdir` hooks with a `pointCwdAt` call scoped to each test that needs a different working directory. (#802)

### ⚙️ Tooling

- Makes `packages/readyup/bin/rdy.js` load `src/bin/rdy.ts` when that file exists, so that `rdy` in a checkout runs without a prior build, and points the root `build:post` and `ci:pre` hooks and readyup's `prepare` and `verify:kits` scripts at the wrapper instead of at the hard-coded source path. (#804)

## 0.45.1 — 2026-11-09

### 🐛 Bug fixes

- Fixes the issue that `rdy run` headed a kit that loaded and then failed, as on an unknown checklist name in `rdy run a:missing b`, with "Kit did not load" and listed it as `did not load` in the summary table, where it now reads `did not run`. (#727)
- Fixes the issue that `rdy` passed a check whose `findings` return was malformed, such as a finding without a boolean `reported`, and makes the runner report that check as an authoring error at `error` severity that names the field and the value received. (#728)
- Fixes the issue that `rdy` started its error messages with `Error` rather than with the program name; `rdy` now prints `rdy: <message>`, and `rdy: <directory>: <message>` for a project that fails in a `--recursive` compile or verify sweep. (#746)
- Fixes the issue that `rdy` printed an unexpected crash in the same form as a handled error and without its stack frames, by printing such a crash as `rdy: internal error: <message>` followed by the stack frames. (#748)

### ♻️ Refactoring

- Makes the warning producers in `readyup`'s `src/run` return their warnings as `list*Warnings` functions instead of writing them to stderr, and has `runHumanMode` and `runJsonMode` print those warnings through the new `writeWarnings`. (#726)
- Extracts the per-kit run loop shared by human mode and JSON mode into `runKitEntries`, an async generator whose events (`runStarted`, `kitLoaded`, `checklistReported`, `kitFinished`, `kitFailed`, and `runFinished`) both modes render, and moves the orchestration tests from the two mode suites into its own suite. (#729)
- Adds a trailing `dependencies` parameter to `runKitEntries`, `runHumanMode`, `runJsonMode`, and `runCommand`, which defaults to their real collaborators, so that a test can pass fakes instead of mocking modules by path. (#730)

### 🧪 Tests

- Replaces the `vi.hoisted` and `vi.mock` scaffolds in the run-loop, run-mode, and `runCommand` suites with fakes built by the new `createRunFakes` helper and passed through that parameter. (#730)
- Moves the advisory and warning-output cases from `runJsonMode.unit.test.ts` to `runJsonMode.advisories.unit.test.ts`, which brings each file under the 500-line limit for a test file. (#730)
- Renames the test helpers in readyup's `src/run/test-utils/` and `src/run/__tests__/` to verb-led names, among them `wrapAsCheck` for `returning`, `wrapAsChecksBuilder` for `buildingReturning`, `wrapAsSkip` for `skipReturning`, and `buildSingleKitEntry` for `singleKitEntry`. (#731)
- Replaces the real-time sleeps in tests with waits that do not depend on wall time, a `setImmediate` yield in the `runRdy` and `readStreamText` tests and a wait for the stub upstream's close in the `speech-proxy` disconnect test, and disables `sky-pilot/no-real-time-sleep` at the two `chrome-tools` polling loops that wait on a real external process. (#742)

## 0.45.0 — 2026-11-05

### 🎉 Features

- Add a publish-placeholder command to thor-npm (#695)

  Adds the `thor-npm publish-placeholder` command, which publishes the `0.0.0` placeholder that npm requires for a new package name before `npm trust` can be configured for it, after checking the name against npm's rules, the npm login, and the registry, and after asking for confirmation unless `--force` or `--dry-run` is passed.

### ♻️ Refactoring

- Splits the presentation deck's `kits.ts` into `kitModel.ts`, `capturedPreflight.ts`, and one module per slide kit, which leaves `kits.ts` only to assemble `KITS` and removes its `max-lines` suppression. (#697)

### 🧪 Tests

- Adds `kitSources.app.unit.test.ts`, which fails when a kit page's source viewer and the kit's model in `kits.ts` name different checks or name them in a different order. (#647)
- Adds `steppedSlides.app.unit.test.ts`, which fails when a stepped slide in the deck contains a different number of step fragments than its highest `data-at` step. (#648)
- Moves each top-level `it.aroundEach` and `it.aroundAll` hook in readyup's test files into a `describe` block, as `vitest/require-top-level-describe` requires as of 1.6.28, and wraps a file's several top-level blocks in one outer `describe` titled for the module file, such as `filesystem.ts`, so that each hook still wraps the same tests the same number of times. (#660)
- Fakes `performance` in the `route.styleSelection.unit.test.ts` test that compares rich output with and without a terminal, so that the duration reported by each run can no longer make the two outputs differ. (#687)

### 📦 Dependencies

- Upgrade eslint-config-typescript to 20.2.0 (#692)

  Upgrades `@williamthorsen/eslint-config-typescript` from 20.1.3 to 20.2.0, which brings `eslint-plugin-unicorn` 79 and `typescript-eslint` 8.72.1, and edits the code across the packages to satisfy the rules that the new versions add. The most widespread of those rules is `unicorn/numeric-separators-style`, which now rejects a separator in a number of fewer than 5 digits, such as `1_000`.

### 📚 Documentation

- Replaces the deck's arrows and position pills with a presenter bar that has separate controls for moving between slides and between the steps within a slide. (#645)
- Adds a grid of slide thumbnails, a speaker-notes panel that marks the paragraph for the current step, and an overlay that lists the deck's key bindings, each opened from the presenter bar or by a key. (#645)
- Replaces the slides in `packages/readyup/presentation/index.html` with the refined prototype's thirteen, whose five kit pages show each run from `renderKit` in a terminal beside the environment panel, and whose run and anatomy slides show only their final state. (#646)
- Extends the deck's kit model in `presentation/src/kits.ts` with the `command` that `renderKit` prints as a run's first line, the `examined` count and `sites` from which it derives a findings check's progress and failure detail, and a repository origin that it prints as a remote breadcrumb, and removes the unused captions and tree rows. (#646)
- Replaces the `rdy run` and `rdy run --json` tabs on the deck's kit demo pages in `presentation/index.html` with a terminal header row whose `--json` switch and `--fail-on` selector set the flags of the run that the page plays, so that the command line, the verdict, the exit badge, and the JSON `failOn` match what `rdy` prints at the chosen threshold. (#647)
- Adds a source viewer to each kit demo page, which shows the kit's source, marks and scrolls to the check that the current step evaluates, and enlarges over the kit area through a zoom control. (#647)
- Makes the run slide and the anatomy slide in `packages/readyup/presentation/index.html` step through the prototype's eight and six steps, and removes the `is-final` class, which showed both slides only in their last state. (#648)
- Replaces the 2 × 2 tile grid on the solution slide of `packages/readyup/presentation/index.html` with four claim rows, each beside its code or terminal sample, and rewrites the headline and the claim copy. (#649)
- Restacks the deck's closing slide as a two-column grid of the solution slide's claims, a full-width box listing the four setup commands, and a single row of links, under the headline "Start with four commands". (#649)

## 0.44.0 — 2026-10-26

### 🎉 Features

- Port chrome-debug from configs.macos into chrome-tools as thor-chrome (#637)

  Ports the `chrome-debug` command from `williamthorsen/configs.macos` into `@williamthorsen/chrome-tools` as `thor-chrome`, which launches Chrome with remote debugging on a profile and port derived from the working directory's repository and branch. Installing the command no longer requires a clone of the configs repository, and running it no longer requires `thor-git`.

- Rewrites the remedy in the `checks-vary-by-directory` warning from `rdy compile` to name the edit: Move the code that reads the repo into one check that asserts the condition on which the dependent checks rely, and assign its `checks` a function that returns them, as `rdy help authoring` describes in "Checks built at run time". (#639)

### 🐛 Bug fixes

- Fixes the issue that readyup's own `default` and `publishing` kits built one `freshness` and `self-containment` check per compiled kit when the kit loaded, which made the checks declared by each kit depend on the directory in which it was imported and made `rdy compile` raise `checks-vary-by-directory` for them. (#639)

### 📦 Dependencies

- Upgrades `vitest` and `@vitest/coverage-v8` from 4.1.12 to 5.0.5, and declares Vitest 5's required `vite` peer at 8.3.5 through the catalog in every workspace. (#632)

## 0.43.0 — 2026-10-22

### 🎉 Features

- Replaces the 💊 pill that marks a fix hint in rich `rdy` output with the 🔧 wrench, which is grey rather than red like the ❌ failure glyph. (#616)
- Colours the `rich` output style of `rdy`, showing each tally in bold in its outcome's colour from the terminal's 16-colour palette and dimming section and summary-table rules, unless `NO_COLOR` is set to a non-empty value or `TERM` is `dumb`. (#620)

### 🏗️ Internal features

- Replaces the formatter hand-written in readyup's presentation deck with `presentation/deck.js`, a committed bundle that `build:deck` builds from `presentation/src/` and that renders each kit page's terminal output, JSON view, and tree, and the "A run, step by step" sample, through readyup's own formatters, with a tool test that fails when the committed bundle is stale. (#622)
- Adds `renderReportSections`, which returns the lines that `reportRdy` joins grouped by the result that produced them, and moves `SCHEMA_VERSION` into `reportSchemaVersion.ts` so that a bundle containing `formatJsonReport` does not include zod. (#622)

### 🧪 Tests

- Adds `captures.app.unit.test.ts`, which renders each deck page in the state of each capture under `presentation/captures/` and compares the result with the captured `rdy run` output, line for line for the preflight and adoption pages and as an ordered subsequence for the partial drift and onboard models. (#622)

### 📦 Dependencies

- Upgrades readyup's runtime dependency `ansi-styles` from 6.2.3 to 7.0.0, whose new Node floor of 22 is below readyup's `engines` range of `>=24`. (#621)

### 📚 Documentation

- Replaces the presentation deck's "Running it" slide with kit pages for four use cases (preflight, drift, adoption, and onboarding) that step through real `rdy run` output and its `--json` report, and adds the `preflight` kit shown on the code slide. (#617)
- Adds the recorded `rdy run` output that each kit page reproduces under `packages/readyup/presentation/captures/`, and excludes those files from Prettier and ESLint so that they stay byte for byte. (#617)

## 0.42.0 — 2026-10-17

### 🎉 Features

- Changes the rich output of `rdy` to mark a failed recommendation with 💡 instead of 💬 and to lead a hint with `👉 Hint:` instead of `💡 Hint:`, so that the light bulb now means only a recommendation. (#605)
- Lets a check's `checks` field take a function, exported as the `RdyCheckBuilder` type, which readyup calls after the check passes to build its dependent checks, so that those checks can depend on the repo under check, such as one check per workspace. (#610)
- Adds the `checks-vary-by-directory` warning to `rdy compile`, which imports each kit a second time from an empty temporary directory and raises the warning when the kit records different checks there or fails to load there. (#610)

### ♻️ Refactoring

- Rewrites the code reported by the new `unicorn` rules, for example by replacing nested loop branches with `continue` and by removing parameters that no caller varies. (#607)
- Splits `compileCommand`, `listCommand`, and `verifyCommand` in `readyup`, `bin/run.ts` in `nodejs-tools`, and `repo-commands` in `repo-tools` into modules by responsibility, and moves the types and helpers that those modules share into leaf modules such as `thor-node-result.ts` and `verb-run.ts`, so that each file falls under the `max-lines` ceiling. (#609)

### 🧪 Tests

- Changes the `stallUntilAborted` test stub to narrow the abort reason with `assertIsError` and reject with it unchanged, as a real `fetch` does, rather than replace a non-`Error` reason with a generic `Error`. (#603)
- Replaces direct reads of a console spy's `mock.calls` in `initCommand.unit.test.ts` and `terminal.unit.test.ts` with `listConsoleLines`, which returns the lines written to the spy. (#603)
- Renames the noun-named test helpers in `readyup` so that each name leads with a verb, such as `packageProvenance` to `buildPackageProvenance`. (#607)
- Splits the oversized `readyup` unit test files into aspect files named `<subject>.<aspect>.unit.test.ts` and moves their shared runners and fixtures into `test-utils` directories, keeping the same test cases. (#609)

### 📦 Dependencies

- Adds `vitest`, `@vitest/coverage-v8`, `typescript`, and `@williamthorsen/nmr` to the workspace catalog at the versions that the root `package.json` pinned, switches the root to `catalog:` for them, and declares `vitest` as a `catalog:` dev dependency in every package, plus `typescript` and `@williamthorsen/nmr` in `readyup`. (#602)

### 📚 Documentation

- Adds `packages/readyup/presentation/index.html`, a nine-slide reveal.js deck with speaker notes that explains what ReadyUp does, from writing a check to gating a pipeline, and includes an animated slide that steps through a run. (#597)

## 0.41.1 — 2026-10-17

### 📦 Dependencies

- Upgrades `@typescript-eslint/utils`, `@williamthorsen/strict-lint`, `@williamthorsen/tsconfig`, `lefthook`, `prettier`, readyup's `es-module-lexer`, and the catalog's `zod` to their latest releases. (#595)

## 0.41.0 — 2026-10-15

### 🎉 Features

- Adds each doc file's name without `.md` as a name for its `rdy help` topic, so that `rdy help authoring-kits` prints the same topic as `rdy help authoring`. (#564)
- Makes `rdy run --jit` resolve `pickJson` calls when it loads a kit source, reading the JSON file on every run so that an edit to a picked field takes effect without `rdy compile`. (#565)
- Adds the `source-not-run` warning, which `rdy run --sources` writes to stderr and to the JSON report's `warnings` for each source in the config's `sources` list that does not publish any of the requested kits, naming the kits that the source does publish and the `rdy run --sources <kit>` and `rdy run --sources --all` runs that would include them. (#567)
- Expands the `No kits to run.` message of an empty `rdy run --sources` run to name the requested kit that the listed sources do not publish, and to suggest `rdy run --sources <kit>`, `rdy run --sources --all`, and `rdy list --sources`. (#567)
- Adds a hint naming `rdy run --from <source>` with the same kit and checklist selection to the error that `rdy run --sources` raises for a checklist selection, in both the `kit:checklist` and the `--checklists` form. (#567)
- Rewrites the error for combining the source flags `--file`, `--from`, `--sources`, and `--url` to state what each given flag selects and to ask the user to keep one. (#567)
- Replaces the `[0 of 0]` fraction that `rdy` printed for a check returning findings with the number of files that the check examined, such as `[12 files examined]`, counting the files read through `readTrackedSources` or declared in `scanned`. (#568)
- Adds an optional `examinedCount` field to the JSON report entry of a check that returned findings, containing the number of distinct files that the check examined. (#568)
- Renames the `rdy list` section that lists TypeScript kit files, the kits that `rdy run --jit` runs, from "Sources" to "Uncompiled", which separates it from the `sources` config key and the `--sources` flag, both of which name packages and repositories that publish kits. (#569)
- Adds an example of the `sources` config syntax to the instruction line of the "Available" section in `rdy list`, naming only the first candidate package, as in `sources: ['npm:@acme/release-kit']`. (#569)
- Makes `rdy run` read the repository's manifest when a repository kit returns 404, and report the kits that the repository publishes, a listed kit whose bundle is missing, or a missing manifest that suggests a wrong repository or ref. (#570)
- Changes the hint for a missing remote manifest to ask the reader to check the repository and the ref, and adds the credential sentence only when a token was not sent, where the hint previously named only the credential. (#570)
- Makes `rdy run` and `rdy list` fail with a `usage` error before any kit heading when a local or `dir:` `--from` path does not exist, naming the path and, for a relative path, the working directory against which it was resolved. (#570)
- Adds a `--config` option to `rdy verify`, which names the config file whose compile settings select the kit sources to check and cannot be combined with `--recursive`. (#571)
- Adds an `uncompiled` list to the `rdy verify --json` output, which names each uncompiled kit source by `name` and `source`, adds `project` under `--recursive`, and is present only when it is not empty. (#571)
- Adds a hint to the error that `rdy verify` raises when the manifest file is missing, naming `rdy compile` and repeating any `--manifest` value so that the command can be rerun as written. (#572)
- Adds a hint to a single-project `rdy compile` that finds neither kit sources nor a manifest, naming `rdy init` when the source directory is the default one and otherwise asking for a kit source in the configured directory, and adds the same text to the `--json` payload as an optional top-level `hint` field. (#572)
- Ends every human `rdy run` report with a verdict line, such as `Run failed (fail-on: error)`, that names each kit's `--fail-on` threshold, or that reports the run as incomplete when a kit could not run, and writes it after the stderr warnings so that it is the last line of a merged CI log. (#573)
- Adds a line above the verdict that counts the failing checks hidden by a `--report-on` threshold above `--fail-on`, and names the `--report-on` value that shows them. (#573)
- Names the package or repository that published the kit in the `version-skew` warning, as in `kit "default" from @acme/kits`, and drops the recompile remedy for such a kit while keeping it for a kit from a local directory or a `--url`. (#574)
- Makes `rdy` stop with a usage error that names the word and points to `rdy --help` and `rdy list` when a bare word names neither a command nor a kit, instead of running the word as a kit. (#579)
- Makes `rdy` treat `--sources` as a source flag, so that `rdy <word> --sources` runs a kit published only by a configured source rather than rejecting the word as an unknown command. (#579)
- Replaces the colored circles that marked statuses in `rdy`'s rich output with markers of distinct shapes: ❌ for an error, 🔶 for a warning, 💬 for a recommendation, and ✅ for a pass. (#580)
- Makes the `rdy run` summary table put every row on two lines, with the breadcrumb on the first and the duration and counts aligned beneath it, when one row is wider than the terminal or than the width that `COLUMNS` sets. (#582)
- Wraps the help text of `rdy --help`, each command's `--help`, and the topic list to 80 columns, aligning continuation lines under each option's description. (#582)
- Changes the starter kit written by `rdy init` to pass on its first run in a fresh project, by adding a `package.json exists` check and giving the `NODE_ENV is set` check the severity `warn`, which reports an unset `NODE_ENV` without failing the run. (#584)
- Labels each file that `rdy init` creates or overwrites with a new `WRITE` token (💾 in rich style) instead of `PASS`, and labels a file that is already up to date `SKIP`. (#584)
- Replaces the first two next steps printed by `rdy init` with one that names `.readyup/kits/default.ts` as the file in which to replace the starter checks, dropping the step to customize `.config/readyup.config.ts`, which already declares the compile settings at their defaults. (#584)
- Makes `rdy compile` record each checklist's check names, in declaration order, in a new optional `checklistChecks` field of the kit's manifest entry, which manifests written by earlier versions can omit and still parse. (#586)
- Adds the `--checks` flag to `rdy list`, which lists each checklist's check names one level below it in every listing view, adds `checklistChecks` to each `--json` row, and marks a kit whose manifest does not record the names with "(checks not recorded; recompile to record them)". (#586)
- Extends the `pragma-unused` warning to name each id of an unused pragma that does not match any loaded check, with a remedy that gives the printed form of a loaded check that declares the same id, such as `toolbelt.errors/no-instanceof-error`, or the general `<package>/<id>` form otherwise. (#587)
- Fits each `rdy help <topic>` topic to the terminal's width, wrapping prose at 80 columns or the terminal's width, whichever is narrower, and printing a table too wide for the terminal as a list with one item per row. (#588)

### 🐛 Bug fixes

- Fixes the issue that `rdy compile` failed with `Unexpected token 'export'` and `rdy run` failed with `Cannot resolve 'readyup'` in a project whose `package.json` declares `"type": "commonjs"` or no `type`, because Node loaded each compiled kit as CommonJS. (#561)
- Fixes the issue that `rdy compile` deleted a kit's compiled bundle when the recompiled kit failed validation, which left the kit without its new bundle or the previous one. (#562)
- Fixes the issue that `rdy compile` and `rdy verify --rebuild` told every project to run `pnpm add --save-dev esbuild` when esbuild was missing, whatever package manager the project uses. (#563)
- Fixes the issue that the next steps printed by `rdy init` omitted esbuild, so a project without it failed at the `rdy compile` step; one install step now names every missing package, readyup and esbuild, in a single command. (#563)
- Fixes the issue that `rdy help <topic>` printed each link as raw Markdown, such as `[text](file.md#anchor)`, naming a file that `rdy help` did not accept; a link to another topic now prints as its text followed by `(rdy help <topic>)`, and an absolute URL as its text followed by the URL. (#564)
- Fixes the issue that `rdy help <topic>` printed emoji under `--style plain`; each emoji now prints as the word that plain output uses in its place, such as `PASS`, or is removed when plain output does not have a word for it. (#564)
- Fixes the issue that `rdy verify` passed a kit source that was never compiled, including after a first compile that failed every kit and wrote a manifest that lists none. (#571)
- Fixes the issue that the `publishing` kit failed `rdy run --sources --all` in a project with no compiled kits, by reporting a missing `.readyup/manifest.json` that the `default` kit skips in the same run, and now skips its `files` allowlist, manifest, and `default.js` checks there with the same reason. (#575)
- Fixes the issue that `rdy verify` reported an edit to or deletion of a kit's own source twice, and `rdy run` an edit to it, as a stale source and again as a stale inlined input, which implied that a second file had changed. (#576)
- Fixes the issue that one edit to a kit's source failed two of the publishing kit's freshness checks, "Its source is unchanged" and "Everything it inlined is unchanged", instead of only the first. (#576)
- Fixes the issue that `rdy compile` failed a module shared by the kits with `Kit file must export checklists` and did not name `compile.exclude`, which keeps such a module out of the sweep; the hint now appears in the human report and in the kit's `--json` `error` string. (#577)
- Fixes the issue that `rdy run` reported a kit that threw while loading only by the bare exception, which left the failing kit unnamed in a run of several kits; the error now names the kit and its file, under `--jit` and for a compiled kit alike. (#578)
- Fixes the issue that a relative or absolute import that does not resolve was reported as an uninstalled package with an install remedy; readyup now reports it as a missing file and names the file that contains the import. (#578)
- Fixes the issue that a human-mode `rdy run` left a kit that failed to load out of the summary table and the `Total:` line; the kit now has a failed row that reads `did not load`, the `Total:` line is marked failed, and the kit's stdout heading states that it did not load. (#578)
- Fixes the issue that the `compile`, `init`, `list`, `run`, and `verify` help screens listed the `--style` values `auto`, `plain`, and `rich` without their meanings, and that the main help gave the meanings in a different order from the values. (#583)
- Fixes the issue that the help footer and the kit scaffolded by `rdy init` named the `consult-readyup-kits` skill without saying how to obtain it; both now point to "Agent guidance" in `rdy help authoring`. (#583)
- Fixes the issue that the `--detail` missing-value error said that the flag "requires a projection", a term that the help does not define; the error now asks for a level of detail (`summary` or `full`). (#583)
- Fixes the issue that `rdy help publishing` described the `setup` checklist with the replaced `packages` key and said that `rdy list` always shows an **Internal** section, and adds the missing explanation to "Listing kits" of why `rdy list` brackets the kit placeholder when a `default` kit exists. (#583)
- Fixes the issue that the failure detail of `missingFrom`, and therefore of `filesExist` and `hasJsonFields`, was a lowercase label such as `missing files: a.txt, b.txt` rather than a sentence such as `Of the files, a.txt and b.txt are missing`, with a verb that agrees with the number of missing items. (#585)
- Fixes the issue that the default kit's sources check reported an unlisted kit as `missing from "sources": npm:unlisted-kit` rather than as the sentence `npm:unlisted-kit is not listed in "sources"`. (#585)

### 🧪 Tests

- Splits the `layoutEngine` and `runHumanMode` unit test files by aspect to keep each under the 500-line test-file ceiling, and moves their shared fixture builders and run helper into `test-utils` modules. (#578)

### 📚 Documentation

- States in the README's installation section, the publishing guide, and `rdy compile --help` that compiling kits needs esbuild, an optional peer dependency that running compiled kits does not need. (#563)

## 0.40.0 — 2026-10-07

### 🎉 Features

- Adds to the `setup` checklist of readyup's `default` kit a check that names each installed direct dependency that publishes kits and that `.config/readyup.config.ts` lists in neither `packages` nor `omittedPackages`, which `rdy run --packages` therefore does not run; the check skips when the config lists no packages. (#506)
- Adds the `omittedPackages` config key, which lists installed kit-publishing packages that the project leaves out of `packages` on purpose, so that the owner listing of `rdy list` no longer proposes them as available and the `default` kit's new check does not report them. (#506)
- Exports `loadRdyConfig(fromDir?)` from `readyup/check-utils`, which returns a project's resolved readyup config from `.config/readyup.config.ts`, or the defaults when that file does not exist, regardless of a run's `--config` flag. (#506)
- 🚨 **Breaking:** Replaces the config's `packages` and `omittedPackages` lists with `sources` and `omittedSources`, and the `--packages` option of `rdy run` and `rdy list` with `--sources`, so that a config entry is spelled as `--from` takes it: `npm:<name>`, `github:`, or `bitbucket:`. (#508)
- Adds `github:` and `bitbucket:` repository entries, optionally pinned with `@ref`, to the `sources` list, which `rdy run --sources` and `rdy list` expand through the kit manifest that each repository publishes, so that a repository's kits run with the installed packages' kits rather than through a separate `rdy run --from` invocation. (#508)
- 🚨 **Breaking:** Namespaces the check IDs of a kit loaded from a `github:` or `bitbucket:` source as `owner/repo/<id>`, in the output and in pragmas, because every organization's `.github` repository has the same name. (#508)
- 🚨 **Breaking:** Changes the JSON output of `rdy run` and `rdy list` to identify a kit by its source as the config or the command line spells it, renaming `origin.package` to `origin.source` and `availablePackages` to `availableSources`, adding `origin` for repository kits, and bumping the report and list schemas to version 2. (#508)
- Pins the `$id` of each published JSON Schema to the readyup release that publishes it, as `https://unpkg.com/readyup@<version>/schemas/<file>`, so that a schema version stays reachable after a later release replaces it. (#508)

### 📚 Documentation

- Adds `CHANGELOG.md` and `.meta/changelog.json` to the `files` field of `overlay` and `readyup`, so that each published npm package includes its release history in readable and machine-readable form. (#504)

## 0.39.0 — 2026-10-03

### 🎉 Features

- Adds `rdy verify --recursive`, which verifies every kit project below the working directory against its own manifest, reports each project that cannot be verified as `Error in <dir>` while continuing the sweep, and exits 1 after naming every failed project. (#499)
- Adds an optional `project` field to each kit entry and an optional `projects` list of `project`, `passed`, and `error` to the `rdy verify --json` payload, which `--recursive` emits and which leave the schema at version 1. (#499)
- Adds the `generated-unmarked` warning to `rdy run`, which names each tracked JavaScript-family file that a check read, that looks minified or opens with a bundler header, and that `.gitattributes` does not mark as generated, together with the root-anchored `.gitattributes` line that stops kits from reading it. (#502)

### 🐛 Bug fixes

- Stops `rdy` from showing a check's `fix` inline, under "Fixes", and as `fix` in the JSON report when the check's `check()` or `skip()` throws or returns a value that the runner cannot interpret, which presented a crash in the kit as a remedy for the consumer's repo. (#490)
- Replaces "ships" and "sits" in the `publishing` kit's description and in two of its check names, which now read `The "files" allowlist includes …` and `Every recorded kit is in …`. (#495)
- Corrects the grammar of several messages printed by `rdy`: `Unresolvable fix:` messages now capitalize the sentence after the label, and the `rdy run --diagnose` skip remedies and the `rdy verify` compile-failure remedy now use "in which" and "so that" in place of "where" and "so". (#496)
- Rewords the three errors that `readyup`'s workspace discovery throws for an unsupported `pnpm-workspace.yaml` construct or a workspace negation pattern, which addressed the reader as "you", to end with "To request ... support, please open an issue." (#497)
- Stops `rdy init` from addressing the reader as "your" in a next step, which now reads "Customize .config/readyup.config.ts with the compile settings for this project." (#498)
- Replaces the figurative "ships" in the `json-inlined` warning from `rdy compile`, which now says that every field of the imported JSON file "is included in" the kit. (#498)
- Fixes the issue that `rdy compile` failed on a kit that inlines a CommonJS dependency, such as `yaml`, that calls `require()` on a Node built-in or with a computed specifier, or calls `require.resolve()`. (#501)

### 📚 Documentation

- Replaces figurative verbs and unclear `so` clauses in readyup's reference docs, README, `rdy help` output, and the `consult-readyup-kits` skill, which readyup publishes to kit authors. (#495)
- Rewrites comments and test names in readyup's run, bin, reporting, layout, and verify modules to follow the plain-speech doctrine and writing conventions, and records the sweep in `.agents/revise-prose.yaml`. (#496)
- Revises the doc comments and test titles in `readyup`'s `check-utils`, `portable`, `kits`, `kitImports`, `installed-packages`, and `projects` modules to the current writing rules, including the kit-authoring type descriptions in `kits/types.ts` that kit authors see in their editors. (#497)
- Rewrites comments and test names across `readyup`'s `src` to align with the current plain-speech and writing conventions. (#498)

## 0.38.0 — 2026-09-17

### 🎉 Features

- 🚨 **Breaking:** Name kits compiled from nested source directories, and enumerate them (#483)

  - Changes the name of a kit compiled from a subdirectory of `compile.srcDir` to its path below that directory, so a kit compiled from `ops/deploy.ts` is named `ops/deploy` and runs under that name, while a kit at the top of `compile.srcDir` keeps the name that it has.
  - Extends bundle enumeration to the whole kit directory, so `rdy list`, `rdy run --all`, `rdy list --from <dir>`, and the kits of a configured package include nested kits when no manifest records them.
  - Allows `rdy compile <file>` under `--config`, naming that kit from the named config's `compile.outDir` so that it matches the entry that a sweep of the same source records.

  Migration: Rename each nested kit to its full path wherever a script, a config, or a manifest reader names it, so that a kit compiled from `ops/deploy.ts` is `ops/deploy` rather than `deploy`. A nested kit could not be run by name before this change, so only `--all` runs and manifest readers observed the old names.

### 🐛 Bug fixes

- Prevent a value preview from ending in a lone surrogate (#479)

  - Fixes a value preview in a `rdy` check diagnostic that truncation cut into an emoji, an accented character, or another cluster stored as more than one UTF-16 code unit; a split emoji rendered as a replacement character.

- 🚨 **Breaking:** Resolve a project's kits against its configured directories (#485)

  - Fixes `rdy run <kit>` and `rdy run --jit <kit>`, which looked only in the hardcoded `.readyup/kits` and so found no kit in a project whose `compile.outDir` or `compile.srcDir` names another directory.
  - Corrects `rdy run --all --jit`, which read every `.ts` file at the top level of the kits directory rather than the sources that `compile.include` and `compile.exclude` select, skipping a kit compiled from a nested source and running a shared helper module as a kit.
  - Stops a kit name that is absolute or that holds a `..` segment from loading a module outside the kits tree, as `rdy run ../../../../../../etc/hosts` did: `rdy run` now exits with a usage error naming `--file` and `--from dir:` as the ways to run a kit from elsewhere.
  - Splits `rdy list` into a "Sources" section and an "Internal" section, each headed by the command that runs its rows, since a project that set `internal.dir` or `internal.infix` previously got no row for a source that `rdy run --jit` runs.

  Migration: In a project that sets both `internal.dir` and a `compile.srcDir` outside `.readyup/kits`, move the internal kits under `compile.srcDir`, or rewrite `internal.dir` as their path relative to it, because `internal.dir` now resolves against the compile directories rather than against `.readyup/kits`. A project that leaves `compile.srcDir` at its default needs no edit.

### ♻️ Refactoring

- Replace the local style resolver and glyph model with toolbelt.terminal (#486)

  - Replaces readyup's local style resolver (`layout/resolveStyle.ts`) and glyph tables (`layout/richFormatter.ts`, `layout/plainFormatter.ts`) with `resolveOutputStyle` and `defineGlyphSet` from `@williamthorsen/toolbelt.terminal`, defining one glyph set in `layout/formatter.ts` that keeps the existing token names, emoji, and plain words.
  - Changes style selection to the shared resolver's rules: `auto` renders plain under `TERM=linux`, and `rdy` reports a spaced `--style` followed by a dash-led argument as `--style requires a value` rather than as an unknown style.

### 🧪 Tests

- Move every hand-rolled temp-directory fixture onto createTempTree (#480)

  - Moves the twenty-six readyup and overlay suites that still built a temporary directory of their own onto `createTempTree` from `@williamthorsen/toolbelt.testing`, with `pointCwdAt` for the suites that move the working directory, leaving the repo one temporary-directory idiom rather than two.
  - Fixes four suites whose scratch directory took a name fixed for the whole file, so a crashed run left a directory that the next run reused rather than replaced, three of them inside `packages/readyup` and covered by no `.gitignore` entry.

## 0.37.0 — 2026-09-15

### 🎉 Features

- Accept as const literals in the authoring types and check utilities (#459)

  - Makes the array fields of `RdyCheck`, `RdyChecklist`, `RdyStagedChecklist`, `RdyKit`, and `RdyConfig` readonly, so a kit or config literal asserted `as const` at any level typechecks through the `define*` helpers.
  - Widens the list parameters of `filesExist`, `hasJsonFields`, and `missingFrom` in `readyup/check-utils` to readonly arrays, so a kit can pass them a list asserted `as const`.

- Add rdy compile --recursive to compile every kit project in one run (#460)

  - Replaces the `pnpm -r exec rdy compile` guidance in `docs/publishing-kits.md` with `rdy compile --recursive`, which produces the same result for each project as a plain `rdy compile` run in the project's directory but compiles every project with the readyup and esbuild that run the command rather than with each workspace's own install.

- Add --all to rdy run to run every kit in the selected source (#461)

  - Adds `--all` to `rdy run`: With no source flag it runs the project's compiled kits, and with `--jit`, `--internal`, `--from`, or `--packages` it runs every kit in that source, including each configured package's kits other than `default`.

- Cache remote kit and manifest fetches, and add --no-cache (#462)

  - Makes `rdy run` and `rdy list` reuse a cached remote kit or manifest without a request for as long as the server's `Cache-Control` header allows (5 minutes on GitHub, 15 on Bitbucket), so a kit pushed within that window can run from the older copy.
  - Adds a `--no-cache` flag to `rdy run` and `rdy list` that forces a fetch of every remote kit and manifest even when a fresh copy is cached.

- Accept --config in rdy run, compile, and list (#463)

  - Adds a `--config <path>` option to `rdy run`, `rdy compile`, and `rdy list` that loads the named file in place of `.config/readyup.config.ts`. Directories named inside the file resolve against the working directory, as they do for the default config, not against the file's own directory.

- Warn when rdy compile bundles a JSON file into a kit (#466)

  - Adds the `json-inlined` warning, which reports that every field of a bundled JSON file outside `node_modules` ships in the kit and that any edit to the file marks the kit stale, and which suggests replacing the import with `pickJson` to inline only the fields that the kit names.
  - Fixes the issue that `rdy compile` and `rdy verify --rebuild` failed with `ENOENT` on a kit whose modules imported the same JSON file both with and without an import attribute.

- Show kit checklists and checklist selection hints in rdy list (#467)

  - Adds a row for each checklist beneath its kit in every human-readable `rdy list` view, with names that `rdy list` reads from the manifest written by `rdy compile`, so a kit that has not been compiled shows no checklists.
  - Adds `checklists` to `rdy list --json` rows for kits published by packages, which previously omitted the field.
  - Makes `rdy list` and `rdy init` exit with a usage error when given a positional argument, which both commands previously ignored.

- Add compile.exclude and fail sweep sources that share a kit name (#469)

  - Adds `compile.exclude`, a glob or list of globs that removes sources from a `rdy compile` sweep even when `compile.include` matches them, and lets `compile.include` take a list as well, so that a sweep can compile kits in subdirectories while leaving out helper modules and tests.
  - Makes a sweep fail each source that shares its kit name with another, such as `deploy.ts` and `ops/deploy.ts`, instead of writing two manifest entries under that name, while the other kits still compile and `rdy compile` exits 1.

- Prune orphaned kit bundles in rdy compile and report unrecorded ones (#472)

  - Makes a batch or `--recursive` `rdy compile` delete the bundle of a kit whose source is gone, instead of leaving the `.js` file for `rdy run <name>` and remote consumers to load.
  - Makes `rdy compile` keep a bundle edited since it was compiled, and fail until `rdy compile --force` deletes it.
  - Extends the `freshness` check in readyup's `default` and `publishing` kits to fail on every unrecorded bundle under `.readyup/kits`, not only when the manifest records no kits.

  Migration: Delete by hand each bundle named by a `bundle-unrecorded` warning or by the `freshness` check. A bundle left behind by an earlier `rdy compile` is no longer recorded in the manifest, so the upgraded compile reports it rather than deleting it, and the `publishing` kit fails until it is deleted.

- Let a failing check outcome describe its own fix (#478)

  - Adds an optional `fix` to `CheckOutcome`, which `rdy` reports in place of the check's `fix` when the outcome fails.

### 🐛 Bug fixes

- Report failures that escape every awaited call instead of crashing (#464)

  - Makes `rdy` end the run at once with exit code `2` when such a failure surfaces while the run is still in progress, and report it on stderr or, under `--json`, as an `internal` error envelope in place of the report.

- Accept a substring in fileContains and fileDoesNotContain (#465)

  - Fixes inconsistent matching for a `g`- or `y`-flagged regex reused across calls, which could match a file on one call and fail on the next because a matching call advanced its `lastIndex`.

- Count tagged-template and member-access uses in countPackageUsage (#473)

  - Fixes the issue that `countPackageUsage` omitted every use of an export written as a template tag (`` dedent`…` ``) or reached through a member (`IntSeededRng.spawn(…)`), which led an adoption check built on the count to report partial or no adoption for a project that uses the export throughout.
  - Stops `countPackageUsage` from counting a call through a namespace import (`errors.describeError(…)`), which it counted before.

- Abort remote kit and manifest fetches that take longer than 30 seconds (#474)

  - Fixes the issue that `rdy` would hang until the end of Node `fetch`'s 5-minute timeout when a host serving a remote kit or manifest accepted the connection but never responded, or stopped sending partway through the response.

### 📦 Dependencies

- Upgrade es-module-lexer to v3 (#477)

  - Keeps `scanReadyupImports` from reporting a dynamic import such as ``import(`readyup/${x}`)``, which v3 reports as the glob specifier `readyup/*`, because passing that specifier through would make `rdy run` reject the kit for an unknown subpath.

### 📚 Documentation

- Apply the writing standard to the README and reference docs (#458)

  - Rewrites the prose of `packages/readyup/README.md` and the six files in `packages/readyup/docs/` to follow `plain-speech` and `williamthorsen-writing-preferences`.

## 0.36.0 — 2026-09-12

### 🎉 Features

- Check README file length against npm cap and split readyup's README (#455)

  - Adds a check to the `publishing` kit that fails a package whose README exceeds npm's 64K-code-point limit.
  - Makes `rdy help <topic>` print a whole doc file instead of a section of the README, and adds a `running` topic covering how to select what runs, read the output, and suppress a finding.
  - Moves readyup's reference documentation out of `README.md` into linked files under `docs/` that ship with the package.

  Migration: Where `rdy run --from npm:readyup publishing` now reports a README over the limit, move its reference sections into separate files and link them from the README.

### 🧪 Tests

- Share Vitest settings between the root and package configs (#454)

  - Moves readyup's source aliases and `unstubEnvs` into a new `vitest.shared.ts` that all three Vitest configs pass to the config factory, so a root-collected run such as `nmr test:watch` resolves `readyup` to `packages/readyup/src/` rather than to the compiled `dist/`.
  - Removes `RDY_STYLE=rich` from `packages/readyup/vitest.config.ts` and instead passes `--style rich` in the two route tests that assert rich output, so that the config does not determine how the suite renders.

### 📚 Documentation

- Cut check-utils doc prose that its exported doc comments already state (#456)

  - Cuts `packages/readyup/docs/check-utils.md` by deleting the paragraphs that restate doc comments on exports of `readyup/check-utils`, and states in its introduction that those comments contain each utility's edge cases.
  - Adds to the doc comments of `buildFindingReport`, `countPackageUsage`, and `hasMinDevDependencyVersion` the facts that were stated only in the doc file or on an unexported symbol, so that the published declarations include them.
  - Updates the `readyup-kits` rulebook, published as the `consult-readyup-kits` skill, to name the declaration files as the source of each utility's edge cases.

## 0.35.1 — 2026-09-08

### 🐛 Bug fixes

- Eliminate orphaned imports of externalized specifiers from kit bundles (#452)

  - Stops `rdy compile` from keeping an import of an externalized specifier after tree-shaking removes its last consumer, so a compiled kit no longer carries a dead import of a `node:` builtin or of `readyup` in named, default, or namespace form.

### 🏗️ Internal features

- Extract isHtmlBody helper from remote-fetch soft-404 detection (#453)

  - Adds `isHtmlBody` under readyup's `portable/` directory, internal to the package, and calls it from `loadRemoteKit` and `loadRemoteManifest` in place of the two-line check that each inlined.

### 📦 Dependencies

- Upgrade all dependencies and clear the resulting lint and test failures (#447)

  - Upgrades every dependency to its latest version and edits source and tests across `compositor`, `overlay`, and `readyup` to match.
  - Moves the `Workspace` interface into `buildWorkspaceFromPackageJson.ts`, clearing a type-only cycle violation.
  - Documents in ReadyUp's README that each published schema document names its payload under `$defs` behind a root `$ref`, and that `schemaVersion` governs the payload's fields rather than the document's rendering.

  Migration: Where code reads `required` or `properties` off a document published under `readyup/schemas`, follow the root `$ref` into `$defs` instead, or read the document through a JSON Schema validator.

### 📚 Documentation

- Document the check-utils contract on its exported symbols (#442)

  Adds behavior facts to the doc comments of `readyup`'s exported check utilities, and of `projectJsonFile` and `blankNonCode`: how `hasMinDevDependencyVersion` resolves a `catalog:` specifier, which `.gitattributes` declarations keep a file out of `readTrackedSources`'s sweep, and what `discoverWorkspaces` throws on. Several of these facts move onto the exported symbol from a private helper or a function body.

  Also corrects the documented rule for where a declaration ends.

- Replace transaction, arrival, and bearing metaphors with plainer wording (#448)

  - Rewrites comments, docs, and test names across `compositor`, `readyup`, and the repo root, including ReadyUp's kits and published agent guidance to align with plain-speech doctrine and writing conventions.

- Apply the writing standard to readyup's prose (#450)

  - Rewrites comments, doc descriptions, and test names across `packages/readyup`, including its `.readyup` kit sources and its `agents/` content root, to align with plain-speech doctrine and writing conventions.
  - Rewords six `rdy` message strings, including the kit-staleness warning and `parseKitSpecifiers` errors.

## 0.35.0 — 2026-08-30

### 🎉 Features

- Enforce a kit's minReadyupVersion and warn on version skew (#430)

  Adds `minReadyupVersion` to the ReadyUp kit contract, naming the minimum `readyup` version a kit's checks require. A kit declaring a floor above the running readyup fails to load.

  A kit declaring no floor falls back to an advisory floor, the version its bundle records at compile time, which a lower runner reports as a `version-skew` warning rather than a failure.

- Name the remedy for each failing verdict in rdy verify (#434)

  Adds a remedy to `rdy verify`'s human-readable output, describing how to fix a failing kit.

- Drop linguist-generated and vendored files from the project sweep (#441)

  Excludes generated and vendored files from the files checked by ReadyUp kits. These files are identified by a `linguist-generated` or `linguist-vendored` git attribute.

### 🐛 Bug fixes

- Compare a recorded hash at its own length in rdy verify (#432)

  Fixes an issue where `rdy verify` treated a kit as stale if its manifest contained hashes longer than the eight characters written by `rdy compile`. Every axis now compares the digest at the recorded value's own length. The manifest schema constrains a recorded hash to a lowercase hex digest prefix of 8 to 64 characters.

  Separately, `rdy run` raises a new `manifest-unreadable` advisory when `.readyup/manifest.json` is present but unparseable.

  Two new functions, `hashToRecordedLength` and `isRecordedHash`, have been added to `readyup/check-utils`. `computeHash` now accepts a byte sequence as well as a string.

### ♻️ Refactoring

- Source pluralize from toolbelt.strings and delete the local copies (#429)

  Replaces the repo's copies of `pluralize` and `pluralizeWithCount` with the same functions from `@williamthorsen/toolbelt.strings`.

### 🧪 Tests

- Replace the consistent-test-it file list with per-suite directives (#428)

  Restores `vitest/consistent-test-it` coverage across `readyup`'s test suites and aligns the tests with the rule. The rule is suppressed where the code is incorrectly flagged as faulty. Also sets `reportUnusedDisableDirectives` to `error`.

### ⚙️ Tooling

- Lint and typecheck the kit sources under .readyup (#438)

  Modifies ESLint and TypeScript configs so that kit sources and tests under `.readyup/` are linted and type-checked.

  Also modifies the pre-commit hook to format files using `nmr fmt` (instead of directly calling `prettier`) to align with fleet conventions and benefit from gitignore exclusions.

### 📚 Documentation

- Replace nothing with the value readyup returns, and backtick literals (#426)

  Replaces the vague use of "nothing" in `readyup`'s doc descriptions and test titles with the value the code actually returns, such as the literal scalar or an empty collection.

  Also reformats descriptions to use backticks around literal values.

- Replace the answers metaphor with plainer wording in comments and docs (#433)

  Revises comments, descriptions, test titles, and documentation in `readyup` for clarity.

## 0.34.0 — 2026-08-26

### 🎉 Features

- Export a Workspace fixture builder and document how to test a kit (#425)

  Adds `readyup/testing`, a new entry point whose `makeWorkspace` builds a `Workspace` fixture from partial overrides and fills fields omitted by the caller.

  A "Testing a kit" section has been added to the README, covering both shapes that a kit test can take: a real directory tree for a check that calls `discoverWorkspaces` itself and the builder for a function that takes a `Workspace`.

### ♻️ Refactoring

- Remove readyup's last sub-barrel and enforce barrel placement (#406)

  Removes `readyup`'s last internal barrel file and adds a repo-wide test disallowing the use of a barrel file other than for a published entry point.

### 📚 Documentation

- Apply the comment standard across the readyup package (#410)

  Rewrites the comments throughout `packages/readyup` to align with repo conventions.

- Extend the plain-speech standard to readyup's markdown and test titles (#415)

  Applies the plain-speech standard to `packages/readyup`'s markdown, test titles, and non-test source prose. `carriesPragma` is renamed to `hasPragma` to match naming conventions. The `rdy` binary's missing-build message is corrected to name `nmr build` as the command to run.

- Name the value a description returns instead of calling it nothing (#420)

  Replaces the vague use of "nothing" in `readyup`'s doc descriptions and test titles with the value the code actually returns: `undefined`, an empty string, an empty list, or a property omitted from the returned object.

## 0.33.0 — 2026-08-25

### 🎉 Features

- 🚨 **Breaking:** Report the repo root in every discoverWorkspaces() result (#402)

  Reports the repo root in every `discoverWorkspaces()` result, flagged by a new `isRoot` field on each `Workspace`, so a kit selects what it needs by filtering one uniform list rather than by the repo's shape. `isRoot` is independent of `isPackage`: A monorepo may publish its root, and a member may be private.

  Migration: The returned array now includes the monorepo root, so a caller must filter on `!isRoot` to get only the members. A repo whose root `package.json` is missing or unparseable now throws.

### 🐛 Bug fixes

- Anchor a kit's compile on its own package root (#396)

  Fixes an issue where `rdy verify --rebuild` reported a mismatch for an unchanged kit whenever it ran from a directory other than the one the kit was compiled in. `rdy compile` now anchors a kit on the nearest package root above its source, so the same source in the same package always compiles to the same bundle.

  Committed bundles are unchanged: The package root is the anchor they were already compiled under.

## 0.32.1 — 2026-08-24

### 🐛 Bug fixes

- Resolve a catalog specifier when checking a devDependency floor (#395)

  Fixes an issue where `hasMinDevDependencyVersion` reported every devDependency declared with pnpm's `catalog:` protocol as failing its minimum version. The check now resolves a `catalog:` specifier through `pnpm-workspace.yaml` and measures the floor against the version it finds there; a specifier the file does not resolve still meets no floor.

  Separately, a specifier naming fewer than three version segments (`7`, `^6`) is now measured rather than rejected.

## 0.32.0 — 2026-08-24

### 🎉 Features

- Narrow ownImplementation to the declaration holding the finding (#392)

  Narrows the `ownImplementation` exemption that `buildFindingReport` accepts in `readyup/check-utils` from the file to the declaration. A finding is exempt only where it sits inside the top-level declaration exported under one of the package's recommended names; a neighbouring declaration in the same file is ordinary code and is reported, and a re-exporting barrel exempts nothing.

- Resolve a configured package through the workspace when it is not in node_modules (#393)

  Resolves a configured package through the running project's own workspaces when the package is not present in `node_modules`, so a monorepo can run its own packages' kits over itself without declaring a dependency on them purely to make them resolvable. The fallback applies to both `rdy run --packages` and `rdy list --packages`.

  `node_modules` is still searched first, so an installed package resolves exactly as before. When a configured name matches neither an installed package nor a workspace, readyup now reports `Configured package "X" was not found; it must be a direct dependency of this project or one of its workspaces.`

## 0.31.0 — 2026-08-23

### 🎉 Features

- Exempt the publishing package's own source from its adoption checks (#378)

  Adds `ownImplementation` to `buildFindingReport` in `readyup/check-utils`. When a file in the package's own source exports one of that package's recommended exports, that file is no longer flagged as a candidate to use it. The exemption is file-scoped, so other files in the package are not exempt from the check.

- Widen `readyup/check-utils` to absolute paths and reconcile workspace discovery's `cwd` (#379)

  Widens the path readers of `readyup/check-utils` (`fileExists`, `readFile`, and `filesExist`, and every reader layered on them) to accept an absolute path, which now names the file itself. A relative path resolves against `cwd` exactly as before. An absolute path used to be appended to `cwd`, producing a path that never existed, so these readers silently returned nothing.

  Reconciles the helpers behind `discoverWorkspaces` with the directory they are handed: each now reads its manifests there rather than through the ambient `cwd`.

- Let a source decline a finding with an `rdy-ignore` pragma (#380)

  Adds an `rdy-ignore` pragma that can be included in a comment to decline a ReadyUp finding: `rdy-ignore` covers the line it sits on; `rdy-ignore-next-line` covers the line below it. A declined finding is excluded from the report.

  A pragma without an argument covers every check for the line. The pragma accepts a comma-separated list of check IDs, but narrowing is not yet implemented. A trailing `-- <reason>` is optional.

- 🚨 **Breaking:** Let a pragma name the check whose finding it declines (#381)

  Now supports check IDs in `rdy-ignore` comments, so that a comment can suppress a single check on a line instead of every check.

  Migration: `buildFindingReport` now returns a `FindingOutcome` instead of a `CheckOutcome`. The runner turns that value into the verdict, the detail, and the fraction. A kit that returns it unchanged needs no edit.

- Report a pragma that declined nothing (#384)

  Adds `pragma-unused`, a warning `rdy run` prints for each `rdy-ignore` pragma that declined no finding in the run.

  readyup can only warn about files it knows a check read, so `FindingOutcome` gains a `scanned` field where a check lists the paths it read. Only `.ts` and `.js` files a check reported reading are searched for dead pragmas.

  No kit sets `scanned` yet, so nothing warns today. #385 will record what a check read automatically, so no kit has to declare anything.

- Record a check's sweep without asking it to declare one (#387)

  The sources read by a check through `readTrackedSources` are now recorded, providing an automatic way to gather the evidence needed for the `pragma-unused` warning. A check that reads files some other way declares them in `FindingOutcome.scanned`, and those paths are recorded too.

### ♻️ Refactoring

- Say a pragma suppresses a finding, not declines it (#388)

  Renames readyup's pragma vocabulary from `decline` to `suppress` across `packages/readyup`: the `rdy-ignore` prose in the README and the kit rulebook, the run layer's identifiers and doc comments, and the `pragma-unused` warning, which had not yet been released. Where the same word described a check that skipped, in the ⚪ legend of both documents, it becomes "does not apply".

### 📦 Dependencies

- Upgrade the `toolbelt.*` packages and adopt `isError` (#383)

  Upgrades four `@williamthorsen/toolbelt.*` packages: `errors`, `filesystem`, `packaging`, and `vitest`. `TempTree.symlink` now stores its target as given rather than rewriting it to an absolute path inside the tree, and ReadyUp's affected caller passes `tree.resolve` to keep the link it had.

  ReadyUp now narrows thrown values with `isError` from `@williamthorsen/toolbelt.errors`, replacing inline `instanceof Error`. Inline error coercers have been consolidated into a common `toError` function.

  Also fixes an issue where a kit throwing a value with no string rendering, such as a null-prototype object, crashed the run instead of being reported as an authoring error.

## 0.30.0 — 2026-08-19

### 🎉 Features

- Bundle kit-authoring guidance with readyup (#365)

  Adds kit-authoring guidance to `readyup`, published in the package as a CodeAssembly content root and installed as the `consult-readyup-kits` skill by any repo that names `readyup` under `packages` in its `.agents/codeassembly.yaml` and runs `codeassembly sync`. The guidance states when a check should skip rather than pass, which structures collapse a group of skips, and when a `fix` getter is appropriate. `rdy --help` and the kit scaffolded by `rdy init` both point at it, and the README carries the same doctrine under a new `When a check skips` heading.

- Add the `rdy help` command with README-backed topics (#366)

  Adds `rdy help [<command|topic>]` to readyup. Given a command, it prints that command's help; given one of five topics (`authoring`, `concepts`, `json`, `publishing`, `utils`), it prints the matching section of the shipped README. `rdy --help` now displays the topic list.

- Add `rdy list --packages`, a listing of the kits a project's dependencies publish (#367)

  Adds `rdy list --packages` to `readyup`, which lists the working directory's kit-publishing dependencies as one block per package. The set is every installed direct dependency that publishes kits plus every package the config's `packages` list names. Under `--json`, every package-published kit row now carries `origin.configured`.

- Add `rdy list --recursive --packages`, the repo-wide dependency view (#368)

  Adds `rdy list --recursive --packages`, which reports every workspace below the working directory with the kit-publishing dependencies it declares and the kits each publishes. Each workspace is read under its own `package.json` and its own readyup config, and its run hint begins with the `cd` that reaches it, so every command works from where the sweep began.

  Separately, every listing view now labels its command hint `To run: <command>`, and a package the config omits is marked `not listed in the readyup config` in place of `not configured`.

- Add `blankNonCode` and `getLineAtOffset` to `readyup/check-utils` (#373)

  Adds `blankNonCode` and `getLineAtOffset` to `readyup/check-utils`, the two text primitives a conformance kit's detector needs to tell a site in code from an idiom written in a comment or a string. `blankNonCode` replaces every comment and every literal's text with spaces while preserving the source's length and every line-break position, so an offset found in the blanked text names the same line in the source a reader opens. It reads JavaScript-family syntax.

  Separately, `countPackageUsage` no longer counts a call written in a comment or a literal, nor treats a source that only quotes an import of the package as one making it.

### ♻️ Refactoring

- Consolidate workspace discovery onto the shared directory walker (#371)

  Consolidates `readyup`'s workspace discovery onto `walkDirectories`, the shared directory walker, deleting the private recursive walk that `discoverWorkspaces` carried alongside it.

  A workspace directory that cannot itself be listed is now dropped along with its subtree, where before it survived by being matched from its parent's listing. That brings `discoverWorkspaces` into line with `discoverProjects`, which already swept the tree this way.

### 🧪 Tests

- Move the `route.*` suites onto toolbelt's temp tree and cwd pointer (#361)

  Moves the five `route.*` suites in the `readyup` package off the local `useTempDir` helper and onto toolbelt's utilities: `createTempTree` for the file-scoped tree, `pointCwdAt` for moving the process into it, and `makeFixture` for binding the tree as a Vitest fixture. The helper survives for the eighteen suites not yet migrated, which follow before it is deleted.

- Reshape `useFailingDirectoryRead` and move its suites onto fixtures (#362)

  Moves the `discoverKitProjects`, `list --recursive`, and `walkDirectories` suites onto `createTempTree` fixtures, so each test reaches its tree as a parameter rather than through a module-level handle. Reshapes `useFailingDirectoryRead` to take the tree's root rather than a thunk resolving it, and folds the reader's reset into binding, which retires `passAllReads`. Both suites that point the working directory reach it through `pointCwdAt` rather than a `process.cwd` spy.

- Move three `readyup` test suites onto toolbelt's temp trees (#363)

  Moves three `readyup` test suites off the package's own `useTempDir` helper onto `createTempTree` from `@williamthorsen/toolbelt.filesystem`. The `discoverKitPackages` and `expandConfiguredPackages` suites take their trees as `test.extend` fixtures declared as literal entry maps; the `pnpmWorkspaceYaml` suite builds a tree per test.

- Delete `useTempDir` and move its suites onto toolbelt tree fixtures (#364)

  Deletes `packages/readyup/src/test-utils/tempDir.ts` and moves its remaining consumer suites onto toolbelt's `createTempTree` and `pointCwdAt`, reached through a per-test `makeFixture` fixture. `readyup` no longer carries a temporary-directory helper of its own.

  Separately, narrows `eslint.config.ts`'s vitest suppression block to exact filenames, replacing two globs that reached files needing no suppression.

## 0.29.0 — 2026-08-17

### 🎉 Features

- Add adoption-kit support to `check-utils` (#351)

  Adds four utilities to `readyup/check-utils` for kits that audit a project's own sources: `listTrackedFiles`, `readTrackedSources`, `countPackageUsage`, and `buildFindingReport`. A file is read at most once per process however many kits select it, and the listing behind it is built once for the checks a run starts together. Both readers return `undefined` outside a git working tree.

- Add `--diagnose`, which reports skipped checks that would have passed (#354)

  Adds `rdy run --diagnose`, which runs the `check` of each skipped check and reports the ones that would have passed. It reports them as two new warnings, `skip-masks-pass` and `diagnosis-inconclusive`, written to stderr in both output modes and listed under `warnings` in JSON; statuses, counts, durations, and the exit code are the same as a run without the flag. The flag is off by default because it runs checks that a kit author chose to skip, and such a check may reach a network or a registry.

### 🐛 Bug fixes

- Resolve a check's `fix` only where a failure renders it (#345)

  Fixes the issue that `rdy compile` could delete a just-compiled kit if the kit included a `fix` whose value was a getter that throws. A `fix` written as a data property is still validated as a string at load. A getter that throws or yields a non-string reports `Unresolvable fix: ...` in that failure's remediation slot, keeping the check's own status and declared severity.

### ⚡ Performance

- Memoize workspace discovery so one run walks the tree once (#332)

  `discoverWorkspaces` now scans a repository's workspace layout once per run and reuses the result, rather than rescanning for each check that calls it. The walk costs 3.7 ms in a 19-workspace repository, and one `rdy run --packages` ran it eight times; it now runs once.

  The `Workspace` values a run returns are shared across it, frozen along with their `packageJson`, so a kit that writes to one raises a `TypeError`. A workspace added or removed mid-run is not reported in the results.

### 🧪 Tests

- Adopt toolbelt's `silenceConsole` and retire the hand-rolled console spies (#340)

  Adopts `silenceConsole` from `@williamthorsen/toolbelt.vitest` to replace every hand-rolled `vi.spyOn(console, …)` spy in the repo. The function returns a disposable, so a test binds it with `using` and the console methods it named are restored at the end of the test scope.

  `@williamthorsen/toolbelt.vitest` is added to the ReadyUp configuration; `rdy run --packages` runs the kit bundled with the new package along with other kits.

- Move readyup's remaining stdio spies onto captureStdio (#341)

  Completes the adoption of `captureStdio` from `@williamthorsen/toolbelt.testing` for stdio capture in tests, eliminating all remaining uses of `process.stdout` and `process.stderr` write spies.

## 0.28.0 — 2026-08-15

### 🎉 Features

- Record the compile's input closure in the manifest (#317)

  `rdy compile` now records every file it read into a kit's bundle -- each module the kit imports, and each JSON file `pickJson` drew from -- with a hash of each, on the kit's manifest entry. Only the entry `.ts` and the emitted `.js` were hashed before, so an edit to an inlined module or a picked JSON value left a stale bundle with both recorded hashes still matching. Nothing reads the new record yet; turning it into a staleness verdict comes next.

  A `pickJson` input hashes only the values the kit drew, so an unrelated edit to the same file -- another `package.json` script, say -- does not read as staleness. The record stops at `node_modules`, whose contents the lockfile already pins.

- Verify and warn on a stale compile input (#319)

  Adds a third check to `rdy verify`. Alongside the kit's source and its compiled bundle, verify now re-reads every file the compile consumed -- helper modules the bundle inlined, and JSON values `pickJson` copied in -- and fails when any of them has changed since the build. Editing one of those files moves neither recorded hash, so until now verify reported `ok` on a bundle built from ingredients that no longer existed.

  Verification names every input that failed, separating a changed file from one that is gone and from one whose picked field has vanished. `rdy run` gains a matching `input-stale` advisory, and both reach `--json` at `schemaVersion` 1.

- Check recorded inputs in ReadyUp's own freshness checklist (#321)

  The `freshness` checklist now checks all files bundled into a compiled kit to determine whether the compilation is fresh or stale. For a package that publishes its kits, a bundle stale in one of those files now fails the check.

  `readyup/check-utils` gains `projectJsonFile` and `describeJsonProjectionFailure`, which a kit can use to read and report on the JSON values a compile inlined.

- Record the compile's toolchain so a rebuild mismatch names its cause (#322)

  Improves ReadyUp's ability to diagnose why a kit is reported stale. `rdy compile` now records the esbuild that built each kit and every package the bundle inlined, as `esbuildVersion` and `bundledDependencies` on the kit's manifest entry. On a mismatch, `rdy verify --rebuild` compares them to newly computed values and reports which versions changed, or that none did. Plain `rdy verify` works as before.

### ♻️ Refactoring

- Group readyup's flat src/ root by role (#292)

  Reorganizes the files in the `readyup` package for better usability and maintainability. Functions are now grouped by domain.

- Adopt toolbelt.errors for error-message extraction and cause-chaining (#296)

  Consolidates error-message extraction across the workspace on `@williamthorsen/toolbelt.errors`, replacing the helper `overlay` and `readyup` had each defined for itself along with every inline copy of the same idiom. Failures that wrap a cause now chain through the same library, and lint fails on the inline idiom, naming `describeError` as its replacement. A `catalog:` block in `pnpm-workspace.yaml` becomes the single declaration site for every version more than one manifest declares.

- Regroup readyup's utils modules by role (#298)

  Regroups readyup's source one level below `src/`. The six modules in `utils/`, which shared nothing but their arrival time, disperse to `portable/`, `installed-packages/`, and a new `severity/`; `packages/` becomes `installed-packages/`, its old name having repeated the repo's own workspace root. An eslint rule now rejects a `utils` directory anywhere under `packages/readyup/src/`.

- Split argument parsing out of the run command (#304)

  Extracts `parseRunArgs` and its flag-validation collaborator out of `readyup`'s `src/run/runCommand.ts` into modules of their own: `parseRunArgs.ts` and `validateRunFlags.ts`. `validateRunFlags` (formerly the private `validateFlagConstraints`) takes a narrow `RunFlagConstraints` view of the parsed flags rather than the parser's whole output.

  The constraint matrix is now exercised directly against `validateRunFlags` rather than through the parser, covering combinations the indirection left untested, such as `--internal` with `--packages`.

- Split kit-source resolution out of the run command (#305)

  Extracts kit-source resolution from `readyup`'s `src/run/runCommand.ts` into five modules named for what they export, one each for the source-flag branch, the `--from` switch, the `--packages` expansion, and the two symbols both sides of that edge read. `runCommand.ts` keeps the execution path alone and imports the resolved-entry type rather than declaring it.

  Each new module's tests call it directly and mock nothing. `resolveConfiguredPackages` gains a test file of its own, the `--packages` branch having had none outside the wiring test, which in turn sheds the five cases those unit tests now cover.

- Extract the run command's shared execution kernel (#306)

  Extracts five declarations out of `readyup`'s `src/run/runCommand.ts` into modules of their own: `loadKit.ts`, `kit-staleness.ts`, `resolveRunExitCode.ts`, `resolveThresholds.ts`, and `selectChecklists.ts`. Calling the extracted functions directly reaches guards a `--jit` run could not.

- Split the run command's output modes into their own modules (#307)

  Splits `readyup`'s `runCommand.ts` into three modules: `runJsonMode.ts` and `runHumanMode.ts` take the two output modes along with their rendering helpers and module-private types, leaving `runCommand.ts` with `RunCommandOptions` and the `json` dispatch.

- Adopt toolbelt's captureError and retire every local capture helper (#324)

  Adopts `captureError` from `@williamthorsen/toolbelt.testing` as the standard way to capture an error in tests across the repo, replacing the hand-rolled error-capture helpers.

### 🧪 Tests

- Cover every kit provenance in human-mode block headings (#308)

  Adds missing tests to expand test coverage of `describeKitProvenance` and `runHumanMode.ts` to 100%.

- Adopt toolbelt's captureStdio and retire local stdio capture (#326)

  Retires the local `capturedStdio.ts` (and its hand-rolled variants) in favor of `captureStdio` from `@williamthorsen/toolbelt.testing`. Capture is now a `using` declaration per test rather than a `beforeEach` registered for the whole suite.

### 📦 Dependencies

- Catalog esbuild and declare the peer in devDependencies (#310)

  Declares `esbuild` as a dev dependency of `readyup`, making the peer dependency explicit. Moves the version specification of `esbuild` (also used by the root) to a pnpm catalog.

### 🤖 Agentic support

- Migrate project guidance to the repo-root AGENTS.md (#294)

  Project guidance is updated and moved from .agents/PROJECT.md to AGENTS.md at the repository root. Stale guidance has been removed. Guidance on use of the `nmr` task runner has been removed in deference to the guidance bundled with `nmr` itself.

## 0.27.0 — 2026-08-10

### 🎉 Features

- Export discoverKitPackages from readyup/check-utils (#282)

  `readyup` now exports a `discoverKitPackages` function, which allows a kit to list direct dependencies in the target repo that publish ReadyUp kits.

- Compile kits under readyup's declared TypeScript settings (#284)

  Kit compilation no longer reads the host repository's TypeScript configuration. Kits now compile under a fixed, documented set of settings, so the same kit source compiles to identical bytes in every repository. A kit that imports through a TypeScript path alias no longer compiles; kit imports must now be relative paths or package specifiers.

- Add a run-wide summary table to multi-kit runs (#287)

  A `rdy run` command that runs more than one kit now ends with a summary table: one row for every checklist that ran, and a total across all of them. A failing row points at the output block that explains it. The table is no longer suppressed if a kit fails to load.

- Thin quiet-mode output and settle one grammar for run blocks (#288)

  A `rdy run` filtered with `--quiet` or `--report-on` no longer gives a block of its own to a checklist that has nothing left to report; the run's summary table accounts for it instead. An 11-checklist run that reported 11 blocks now reports 2. What remains reads the same way filtered or not. The total is now labeled to avoid visual confusion with checks.

### 🐛 Bug fixes

- Stop failing a kit-less project, and report check details as sentences (#278)

  Fixes the issue that a project that had `readyup` installed but no kits at its root was flagged as defective. Separately, the guidance on writing good kits now encourages the use of full-sentence messages for clarity, and ReadyUp's own kits have been revised accordingly.

- Exempt a workspace specifier from the version floor (#283)

  Fixes an issue where a minimum-version check reported a repository as running an outdated version of a package that the repository builds itself. `hasMinDevDependencyVersion` now includes this exemption automatically, and kit authors can remove any custom checks to exempt `workspace:` from version requirements.

### ♻️ Refactoring

- Align ReadyUp's test layout and barrel imports with the layout rules (#286)

  Importing a single JSON payload type no longer pulls in every schema module alongside it.

  Test helpers are now included in coverage measurement. Test files are reorganized to follow the in-house file structure and naming conventions.

## 0.26.0 — 2026-08-08

### 🎉 Features

- Run only the default kit under `--packages` unless a kit is named (#274)

  `rdy run --packages` now accepts positional arguments specifying the kits to run. Without positional arguments, `rdy run --packages` now runs only the kit named `default` (if it exists) from each package listed in the configuration.

- Separate run verdict from counts and lead with failures (#276)

  Refines readyup's human-readable report to distinguish the verdict for a run from the counts for each kind of result. Counts now lead with errors instead of passes.

### 🐛 Bug fixes

- Read package versions at run time instead of generating them (#275)

  Fixes an issue where `readyup` and `compositor` could keep reporting an old version after a bump, which also left readyup's warnings about mismatched versions wrong. A fresh install or rebuild is no longer required.

## 0.25.0 — 2026-08-08

### 🎉 Features

- Add repo-wide kit discovery with rdy list --recursive (#253)

  Adds a recursive option to ReadyUp's list command. `rdy list --recursive` reports the kits across an entire repository in a single pass. The listing groups kits by containing project, shows the description each project records for its kits, and pairs each group with the command that runs those kits from the current directory.

- Follow package-specifier extends when reading a tsconfig's language level (#265)

  A check that asserts a project's effective TypeScript language level now gets an answer when the project inherits that level from a base config installed as a package, not only from a config file within the project itself. Such a project previously reported no language level at all, indistinguishable from one that declares none. A base config that still cannot be reached is reported as unresolved rather than as an absent setting.

- Report each kit's compile-time readyup version in JSON output (#267)

  `rdy run --json` now reports which version of `readyup` compiled each kit. No version appears for kits built by older `readyup` versions that did not record it, or for kits run from TypeScript source under `--jit`.

- Decide kit compatibility by what a kit imports (#269)

  A kit incompatible with the version of `readyup` attempting to run it now fails before any check runs, naming the reason and available corrective action. Previously, no guard prevented such kits from running, and a kit could falsely report success. ReadyUp no longer warns about harmless version differences between the `readyup` version that compiled a kit and the one running it.

- Expose the resolved tsconfig extends chain with each config's own declarations (#273)

  ReadyUp now enables kits to determine which config in a tsconfig's `extends` chain declared a given setting. Previously, only the chain's effective language level could be determined. The kit can also distinguish a first-party base config from a third-party framework base, even when the same published config sits at different paths from one install to the next.

### ♻️ Refactoring

- Report causes of read, parse, and load failures; fix lint (#260)

  A failure to read a manifest, parse a remote manifest, or load a compiled kit now names the permission denial, syntax error, or module failure that caused it.

  Also fixes lint violations and removes severity downgrades for the associated rules.

- Migrate to the shared tsconfig (#266)

  Adopts `@williamthorsen/tsconfig` as the standard TypeScript configuration for this repo, replacing the previous hand-maintained copy. Reading a property through an index signature now requires bracket notation or a type that declares the property. Explicit resource management (`using` and `await using`) can now be used.

### 🧪 Tests

- Clear readyup's Vitest lint violations and enforce the rules (#258)

  Fixes deferred violations of Vitest lint rules in the readyup package and restores the severity of the associated rules to "error" when a strict-lint check is run.

### 👷 CI

- Enforce kit-bundle freshness in the quality gate (#272)

  Adds `rdy verify --rebuild` to the repo's quality gate, which now fails when a committed kit bundle has fallen out of date with the installed `readyup`; `rdy compile` clears the failure.

## 0.24.0 — 2026-08-05

### 🎉 Features

- Ship ReadyUp's own kits (default and publishing) (#174)

  `readyup` now ships with two kits that can be run directly from the installed package. `rdy run --from npm:readyup` reports on whether the consuming project's kits are set up correctly and advises fixes. `rdy run --from npm:readyup publishing` checks the readiness of the project's kits for publishing, exiting with an error if checks fail. `rdy list --from npm:readyup` lists the available kits.

- Suggest a credential when a private-repo fetch is refused (#211)

  Adds a hint to the message that `readyup` displays when a remote kit cannot be fetched because a credential is missing. The previously uninformative message is replaced by a message appropriate for the target host (Bitbucket or GitHub). A corresponding `hint` field is added to JSON output when the `--json` option is used.

- Add rdy verify --rebuild to check a kit by recompiling it (#237)

  Adds a `--rebuild` flag to `rdy verify`, which causes the verification to check whether an existing compiled kit bundle exactly matches what its source produces. Previously, a kit was checked only against recorded hashes of its source and its compiled bundle, so a kit could be reported current even if an imported module or inlined data had changed.

  The `--rebuild` flag requires `esbuild`. Because a bundle carries the version of `readyup` that compiled it, upgrading `readyup` makes untouched kits fail until they are recompiled.

- Head every rdy block with a source-first breadcrumb (#240)

  Improves `rdy` output in several ways:

  - more clearly labels `rdy run` output to show the source of the checks being run
  - more clearly labels `rdy compile` output to show the location of kits being compiled
  - adds emojis to identify 🌐 host, 📦 package, 🧰 kit, and 📋 collection
  - removes unneeded blank lines in output

- Let a check declare that it reports only when it fails (#242)

  Kit authors can now mark a check to report only when it fails or is skipped.

- Stop creating a manifest in projects that have no kits (#247)

  Changes the behavior of `rdy compile` so that it no longer creates a manifest if no kits are found to compile. This allows `rdy compile` to be run recursively in a monorepo that has kits in only some workspaces; previously, that operation would have created an empty manifest in workspaces that didn't need one.

  A run that finds no kits now reports whether a manifest was written. In a project with no kits, `rdy verify` now reports a missing manifest.

### 🐛 Bug fixes

- Keep the kit heading from reading as a failure (#244)

  Replaces the 🧰 Toolbox emoji representing kits in `rdy` output with 📓 Notebook emoji. At a glance, the Toolbox emoji's bright red color gave the false impression that a failure had occurred.

### ♻️ Refactoring

- Share temp-directory and stdio scaffolding across test suites (#178)

  Refactors test code to use shared helpers to create a temporary working directory or capture command output; the helpers handle directory cleanup, working-directory redirection, and stream restoration automatically.

- Embed the tier in test file names (#195)

  Every test file now embeds the name of its tier (unit, tool, localhost, or remote), and the naming convention is enforced by a CI check. Tests that use tools outside the test process can now be run separately (`nmr test:tool`).

### ⚙️ Tooling

- Upgrade nmr, release-kit, and v11y-check (#193)

  Upgrades several dependencies, notably `nmr` to 0.24. That upgrade changes Vitest configuration so that test suites are selected by a tier ("unit", "tool", "localhost", and "remote") corresponding to the services they use. `nmr test:unit` and `nmr test:tool` each run one of these; `nmr test:all` runs every suite. `nmr test:integration` no longer exists, and no tests carry the `.int.` infix. The upgraded `nmr` includes a caching feature that skips checks that already succeeded against an identical working tree.

### 📚 Documentation

- Make readyup's shipped exemplars follow the naming and detail contracts (#219)

  Revises ReadyUp's starter template, demo, editor tooltips, and documentation so that they all align with ReadyUp's own check-authoring contract.

  New features:

  - Checks can now report progress as a fraction over any collection, not just files and JSON fields.
  - A failing git ref-sync check now reports the difference between the two refs, and its remediation hint is now shown in the list of fixes, superseded by a hint provided by the kit itself.

## 0.23.0 — 2026-08-01

### 🎉 Features

- Unify command output under one layout engine and vocabulary (#145)

  Improves the output of `rdy` commands, giving them one shared vocabulary of statuses and headings. A run summary with failures now leads with the worst failure rather than a count of passing checks. The reason for a failing check is given on its own line, and nested checks stay aligned. A fix hint now names the check that raised it. Timings are given only for slow checks. A new `--quiet` flag filters out passing checks, keeping skipped and blocked ones, and counts still cover the whole run.

- Add a plain output style and style selection (#146)

  Status in `rdy` output can now be words instead of emoji, readable on a terminal with no emoji font or through a screen reader. Every command now takes `--style auto|plain|rich`, and `RDY_STYLE` carries a standing preference the flag outranks. If `CI` is set or output is not directed to a terminal (a pipe or a redirect), output defaults to plain style.

- Publish kits inside packages and run them from dependencies (#151)

  Allows installed npm packages to serve as the source of a ReadyUp kit. Consumers can call `rdy run --from npm:<package>` and `rdy list --from npm:<package>` to run and list kits in the package. `rdy run --packages` runs the kits of all packages listed in the ReadyUp config. `rdy list` also reports the kits configured packages publish and names installed dependencies that publish kits not listed in the config. Publishing is a one-line change: a package adds its kit directory to the files it ships.

### ♻️ Refactoring

- Fix computed-property-access lint violations (#155)

  Improves the safety of JSON lookups using computed properties in ReadyUp kit operations.

### ⚙️ Tooling

- Migrate to nmr 0.21.0 and the Vitest projects model (#150)

  `nmr test` no longer runs integration tests, and `nmr test:integration` now runs them on their own. Which suite a test file belongs to is decided by its filename suffix: integration tests carry `.int.test.ts`, and a file with any other suffix, or none, is a unit test. Working in this repo now requires Node 24.16.0 or later.

- Enable the Vitest lint plugin and absorb its autofix fallout (#160)

  Adds Vitest-aware lint rules for test files. Errors surfaced by the new rules but not yet addressed have been downgraded to warnings until they can be fixed.

### 📚 Documentation

- Rewrite the README as a complete reference and trim --help (#147)

  Adds comprehensive documentation to ReadyUp's README, covering every command, flag, and authoring field. The `--help` output has been trimmed to concise help on command options and points the reader to the README for details.

## 0.22.0 — 2026-07-24

### 🎉 Features

- Use the skip emoji for skipped compilations and checks (#107)

  Changes the icon for a skipped kit compilation, and for a check skipped as optional, from a magnifying glass (🔍) to a skip-forward symbol (⏭️).

- 🚨 **Breaking:** Unify n/a semantics and make all report views agree (#130)

  Marking a check not applicable now takes that check and all checks nested beneath it out of the run entirely; they neither execute nor appear in the report. A checklist whose gating precondition was not applicable used to report a clean pass with nothing run; it now runs its checks and can surface real failures. A check whose code crashes now fails the run at error severity, whatever severity it declared. The run summary now describes the whole run: counts, worst severity, and exit code cover everything that happened, not only the severities selected with `--report-on`. Terminal and JSON output now report the same counts, and a check that survives the severity filter stays nested under the checks it sits beneath rather than appearing on its own.

- 🚨 **Breaking:** Differentiate exit codes and route failures through JSON (#133)

  `rdy` now distinguishes kinds of failure by exit code. A run that completes but finds problems in the repo or its kits exits 1; an invocation that `rdy` cannot complete at all -- such as a bad flag, an unreadable configuration, or a kit that will not load -- exits 2. Under `--json`, every failure that produces no report now arrives as a parseable JSON error on stdout; previously some printed prose to stderr, leaving stdout empty.

- Keep partial results when a kit fails after dispatch (#135)

  A run that names several kits no longer discards everything it collected when one of those kits fails: results from every kit that ran are now reported alongside the failure, which names the failed kit and why it failed. Failures are reported this way however many kits a run names, including a run whose only kit fails. A run that exits with code 2 can now carry results rather than none at all, and reading the `--json` output now requires checking whether a kit failed before reading its results.

- Add runtime-alignment primitives to check-utils (#136)

  `readyup/check-utils` now exports functions for checking that a repo's runtime declarations agree with each other. The functions check for the ECMAScript year supported by a Node major version, the minimum Node version required by `engines.node`, the Node version pinned in `.tool-versions`, and the `lib` and `target` values set for TypeScript.

- 🚨 **Breaking:** Formalize and slim the JSON contract (#137)

  The JSON emitted by `readyup` can now be validated against JSON schemas shipped with the package. JSON output now covers `list`, `verify`, and `compile` as well as `run`, and each command puts exactly one document on standard output, with all prose on standard error. Reports are also substantially smaller, and a consumer can now ask for a compact view carrying only the failures and the fixes for them.

  Existing consumers of `rdy run --json` must migrate. The result tallies are now grouped under a single object, the pass indicator is now a verdict rather than a tally, and fields carrying nothing are omitted rather than emitted as null.

- Name bun's install command in a bun-managed project (#141)

  ReadyUp now recognizes bun-managed projects and names bun in the installation instructions. A project that installs with bun is recognized as bun even when it also carries a yarn-format lockfile.

- Validate kits, detect staleness, and settle precondition semantics (#142)

  Kits are now validated when they load, and a malformed check fails the whole kit at both compile and run. Previously such a kit ran, with the bad check silently disabled and unable to fail anything.

  readyup now tracks each compiled kit back to the TypeScript source it was built from. `rdy verify` now fails a kit whose source has been edited without a recompile, and `rdy run` warns when the two have parted.

### 🪦 Removed

- 🚨 **Breaking:** Require Node 24 and compile at ES2025 (#129)

  `readyup` and `@williamthorsen/overlay` now require Node 24 or later; neither installs or runs on Node 20 or Node 22, which they previously supported. Node 22 is dropped ahead of its April 2027 end of maintenance. Kit authors should rerun `rdy compile` after upgrading, and the resulting kits require Node 24 as well.

- 🚨 **Breaking:** Retire case-colliding short flags (#134)

  Removes most short flags from `rdy run` and the `-f` flag from `rdy init`; scripts and aliases using them must switch to the long forms. `--checklists` now filters within whichever single kit is selected, not just when that kit comes from a file or URL.

### 🐛 Bug fixes

- Write an empty manifest for a missing source directory (#114)

  Fixes an issue where `rdy compile` failed when its kit source directory had been removed, such as after deleting all of a project's kits. It now regenerates the manifest with an empty kit list instead of leaving behind one that still lists the removed kits, and recreating the directory as a workaround is no longer required.

- Add remediation hints and improve the first-run experience (#140)

  Fixes a set of `rdy` errors that named the wrong problem or the wrong remedy. A kit that has not been compiled is now reported as needing compilation rather than as missing, and a mistyped command is recognized as a typo instead of a missing kit. When a kit genuinely cannot be found, the error now names the directory searched and the kits that are there. A missing dependency is now reported with the file that needed it and the install command for the project's own package manager, and an unknown-option error now points at the command's help. Listing kits no longer fails when the config file cannot be evaluated, and `rdy --help` now shows examples and points to `rdy <command> --help` for per-command detail.

### ⚙️ Tooling

- Migrate build to nmr-compile and drop config/build.ts (#105)

  Build maintenance for the monorepo's packages now comes from the shared `@williamthorsen/nmr` toolchain instead of a build script kept inside this repo. The build output and the published packages are unchanged.

- Adopt nmr devBin to run rdy from source (#110)

  Developers can now run `rdy`, and the build that relies on it, from a clean checkout: No prior build of the readyup package is required. Previously both failed on a fresh checkout.

### 📦 Dependencies

- Upgrade to TypeScript 6 and migrate to typed ESLint configs (#117)

  Upgrades to the TypeScript 6 and ESLint 10 toolchain.

## 0.21.1 — 2026-06-04

### ♻️ Refactoring

- Migrate CLI parser to node:util.parseArgs (#98)

  Reworks how `readyup` parses command-line arguments, with no change to which flags are accepted or to the guidance shown when a value-taking option is given without its value. Two edge behaviors change: passing an unrecognized option now reports a standard error message instead of the previous custom wording, and grouped single-letter boolean flags (for example, `-jJ`) are now accepted.

### 🧪 Tests

- Stabilize compileConfig esbuild-import-failure test (#97)

  Fixes intermittent failures in the readyup test suite, where a set of test cases failed roughly one run in twelve regardless of the code under test. The suite now passes reliably, so a green branch no longer fails the gate on an unlucky run.

## 0.21.0 — 2026-05-18

### 🎉 Features

- 🚨 **Breaking:** Externalize readyup from compiled kit bundles (#88)

  Compiled `readyup` kits no longer inline the `readyup` package. Imports of `readyup` and `readyup/<subpath>` survive in the compiled output as live specifiers and resolve at run time through the `rdy` runner's own installation.

  The `rdy` runner remains the authoritative source of `readyup` for kits it runs — whether invoked via `npx readyup`, `rdy run --from github:…`, a global install, or any other entrypoint. Kits do not need `readyup` as a project dependency, which preserves use cases where readyup is run against environments with no `package.json`.

  🚨 **Breaking:** Node 20.6 or later is now required (was Node 18.17 or later). The `module.register()` API the runner depends on becomes stable at Node 20.6.

- 🚨 **Breaking:** Move check-utils to dedicated subpath export (#89)

  Check utilities now import from a dedicated `readyup/check-utils` subpath rather than the `readyup` package root. Kit authors must split imports: authoring helpers stay on `readyup`; check utilities like `fileExists` and `discoverWorkspaces` move to `readyup/check-utils`.

  `readyup/check-utils` is the stable surface for these imports. After upgrading readyup across a major boundary, recompile kits with `rdy compile` so newly-shipped or changed check utilities are picked up.

- Embed compile-time readyup version and warn on runtime skew (#90)

  The `rdy` runner now prints an advisory when a compiled kit was built against a different readyup version than the one running it. `rdy list` displays the readyup version against which each kit was compiled.

  When `rdy compile`'s batch mode encounters an unreadable manifest, it now surfaces the error and proceeds as if the manifest were absent. Previously these failures were swallowed silently.

## 0.20.0 — 2026-05-04

### 🎉 Features

- Add `rdy list --from github:` remote kit listing (#76)

  Adds support for listing kits from a remote GitHub repository via `rdy list --from github:org/repo[@ref]`. The command fetches the manifest from `raw.githubusercontent.com`, validates it against the manifest schema, and renders the kit list in the same format as the local `--from` modes. A `GITHUB_TOKEN` (when present) is forwarded as `Authorization: token …` so private and rate-limited public repos work without extra configuration. Missing manifests, malformed responses, and network failures all produce actionable error messages with the URL in context.

- Add `rdy list --from bitbucket:` remote kit listing (#80)

  Adds support for listing kits from a remote Bitbucket Cloud repository via `rdy list --from bitbucket:workspace/repo[@ref]`. The command fetches the manifest from Bitbucket's documented file-source API endpoint, validates it against the manifest schema, and renders the kit list in the same format as the `--from github:` and local modes. When `BITBUCKET_TOKEN` is set, the request is authenticated as `Authorization: Bearer …` so private and rate-limited public repos work without extra configuration; without a token, public repos still work anonymously.

- Add `rdy run --from bitbucket:` private-repo support (#82)

  Adds support for fetching kits from private Bitbucket repositories with `rdy run --from bitbucket:`. When `BITBUCKET_TOKEN` is set, the request authenticates as that token; when unset, requests go anonymous and continue to work for public repos as before.

  Improves error reporting for all remote kit sources by always including the source URL in stderr, even when the underlying failure (such as a network rejection) carries no URL of its own. This brings `rdy run` to parity with `rdy list`.

### ♻️ Refactoring

- Generalize `loadRemoteKit` to headers-based auth (#81)

  Generalizes the `loadRemoteKit` helper used by `rdy run` to fetch remote kit files: the GitHub-specific `token?: string` option is replaced with a scheme-agnostic `headers?: Record<string, string> | undefined`. Callers now pre-format their own `Authorization` header (and can add proxy or telemetry headers as needed). Behavior for `rdy run --from github:org/repo` is unchanged.

## 0.19.0 — 2026-04-24

### 🎉 Features

- Add `discoverWorkspaces` check-util for monorepo-aware kits (#74)

  Adds `discoverWorkspaces()` to readyup's `check-utils`, a single helper that enumerates a repo's workspaces across pnpm, npm/yarn, and single-workspace layouts with a uniform return shape. Consumer kits can now answer workspace-iteration questions — including "does this repo have anything publishable?" as `discoverWorkspaces({ filter: (w) => w.isPackage }).length > 0` — without bundling their own `glob` + YAML-parser combination.

## 0.18.0 — 2026-04-23

### 🎉 Features

- Detect drift between manifest and compiled kits (#65)

  Adds drift detection for compiled readyup kits so manual or accidental edits to generated `.js` files can no longer be silently erased by `rdy compile`.

  Adds a new `rdy verify` subcommand that audits the manifest on demand without mutating anything, reporting each kit as `ok`, `drift`, `missing`, or `unverified` and exiting non-zero when any kit has drifted or is missing.

- Add isGitRepo, isAtRepoRoot, and expandHome helpers (#72)

  Adds three generic git-path helpers to `readyup`'s `check-utils/git` subpath:

  - `isGitRepo(path)` returns `true` when the path is inside a git working tree (subdirectories and worktrees count).
  - `isAtRepoRoot(path)` returns `true` only when the path is the top of a working tree, using `git rev-parse --show-cdup` to avoid the path-comparison pitfalls of `--show-toplevel`.
  - `expandHome(path)` expands a leading `~` or `~/` to the user's home directory. Previously this existed as a private `expandTilde` inside `run-git.ts`; it is now exported under a more general name so consumers can reuse the same tilde handling that `runGit` uses internally.

### 🐛 Bug fixes

- Allow explicit undefined on optional authoring-type fields (#69)

  Fixes an issue where TypeScript consumers of `readyup` with `exactOptionalPropertyTypes: true` could not use idiomatic factory patterns to construct public authoring types. No runtime behavior changes.

## 0.17.0 — 2026-04-17

### 🎉 Features

- Add git freshness check utilities (#50)

  Adds git freshness check utilities to readyup's `check-utils` module, enabling kits to verify branch sync state (local-to-local and local-to-remote) without hand-rolling git subprocess calls. The new utilities return discriminated-union results for type-safe status handling and provide check factories with git-status-style diagnostic messages.

- Add manifest schema and `rdy compile` manifest generation (#54)

  Adds a `.readyup/manifest.json` file that is automatically generated on every `rdy compile` invocation, providing machine-readable kit discovery for external consumers. Batch mode writes the full manifest; single-file mode upserts a single entry. A new `rdy list --manifest` flag reads and displays manifest contents. Kit authors can now supply an optional `description` that flows through to the manifest.

- Enable cross-directory kit discovery via manifest (#56)

  Enables `rdy list` to discover compiled kits across directory boundaries by reading location data from the manifest instead of scanning the filesystem. `rdy compile` now records each kit's compiled path, source path, and a content hash in the manifest, making cross-directory resolution possible without filesystem traversal

### 🐛 Bug fixes

- Prevent authoring deps from being bundled into compiled kit (#61)

  Restores compiled kit bundles produced by rdy compile to their pre-regression size of ~7 KB, eliminating a 76× bloat (~526 KB) where every compiled kit silently inlined the entire zod library and its locale files.

### ♻️ Refactoring

- Skip config load for external source flags in `handleRun` (#48)

  Aligns `rdy run` with the rule established by `rdy list`: when an external source flag (`--from`, `--file`, `--url`) is active, project config is not loaded. Makes `internalDir` and `internalInfix` optional in `resolveKitSources`, making the API contract explicit.

### 🧪 Tests

- Add integration test for `pickJson` compile pipeline (#49)

  Adds an integration test that exercises the full `pickJson` compile pipeline — plugin registration, JSON inlining, runtime stub elimination, and valid ESM output — using real fixture files and `compileConfig`.

## 0.16.0 — 2026-04-13

### 🎉 Features

- Add positional kit arguments and multi-kit execution to `rdy run` (#35)

  Promotes kit names to positional arguments (`rdy run mykit1 mykit2`) and adds colon syntax for per-kit checklist filtering (`mykit:check1,check2`). Removes the `--kit` flag and adds `--checklists` for filtering with `--file`/`--url` sources. Restructures JSON output to use a `kits` array with per-kit summary counts, and supports running multiple kits in a single invocation.

- Add utility functions for working with JSON values (#36)

  Adds pure object traversal functions (`getJsonValue`, `hasJsonValue`) for extracting nested values from parsed JSON objects, and a file-level composition (`readJsonValue`) that combines `readJsonFile` with `getJsonValue`. Promotes the existing `isRecord` type guard to the public API.

- Unify kit source selectors into `--from` and default to compiled JS (#38)

  Defaults `rdy run` to compiled `.js` kits and replaces the `--local` and `--github` source flags with a single `--from` flag that uses scheme detection to select the kit source. Adds `--jit` (`-J`) for running from TypeScript source and `--internal` (`-i`) for resolving kits from the configured internal subdirectory.

- Add `pickJson` compile-time JSON inlining (#41)

  Adds compile-time selective JSON field extraction to readyup's esbuild pipeline, so kit authors can inline only specific fields from JSON files instead of bundling the entire file into compiled output.

- Rename rdy identifier to readyup (#47)

  Renames the conventional kits directory from `.rdy/kits/` to `.readyup/kits/` and the config file from `rdy.config.ts` to `readyup.config.ts` across the entire codebase. The `rdy` CLI command name is unchanged — only filesystem conventions adopt the full package name.

### 🐛 Bug fixes

- Update list hints and README to use positional kit syntax (#43)

  Fixes the `rdy list` output to show positional kit syntax (`rdy run --jit [<name>]` for internal, `rdy run [<name>]` for compiled) instead of the stale `--kit <name>` flag syntax. Rewrites the README CLI reference to document all current flags, the five `--from` source types, and the `list` command.

## 0.15.0 — 2026-04-11

### 🎉 Features

- Add `computeHash` and `fileMatchesHash` check utilities (#28)

  Adds hash-based file comparison to the check-utils module for detecting drift in configuration files. `computeHash` is a pure function returning a SHA-256 hex digest via `node:crypto`. `fileMatchesHash` composes `readFile` + `computeHash` for ergonomic use in kit checks, returning `false` for missing files consistent with `fileContains`.

- Add `safeJsonParse` utility for safe JSON parsing (#29)

  Adds a reusable `safeJsonParse` utility that wraps `JSON.parse` in a try/catch, returning `undefined` on invalid input instead of throwing. Refactors the existing `readJsonFile` check utility to use it, eliminating inline error handling.

## 0.14.0 — 2026-04-11

### 🎉 Features

- Make summary counts severity-aware (#14)

  Replaces readyup's three-bucket `passed`/`failed`/`skipped`/`allPassed` summary model with a granular `SummaryCounts` shape that tracks failures by severity (`errors`, `warnings`, `recommendations`), skips by reason (`blocked`, `optional`), and carries a `worstSeverity` indicator.

  The new shape is shared across `ChecklistSummary` (console) and `JsonChecklistEntry`/`JsonReport` (JSON). Console output now renders as `🟢 14 passed. Failed: 🔴 1 error, 🟠 1 warning, 🟡 2 recommendations. Skipped: ⛔ 5 blocked, ⚪ 2 optional` with zero-count entries and empty groups omitted, and combined-summary row icons reflect the worst failed severity per checklist instead of a binary 🟢/🔴 split.

- Add `rdy list` subcommand for local kit enumeration (#23)

  Adds a `rdy list` subcommand that enumerates available kits from the filesystem without loading or executing kit code. Supports two modes: an owner view that loads project config and shows both internal and compiled kits in separate sections, and an external-consumer view (`--local <path>`) that skips config and shows only compiled kits at the target path.

- Add utility functions for common check patterns (#26)

  Adds generic JSON, multi-file, and command-exists utilities to readyup's `check-utils`, giving kit authors ready-made functions for the common "check several things and report what's missing" pattern. Reimplements the package.json helpers as thin wrappers around the new generic forms, eliminating duplicated parsing logic.

### 🐛 Bug fixes

- Normalize CLI output alignment with uniform-width icons (#17)

  Replace the two narrow `ICON_SKIPPED_*` constants in `reportRdy.ts` with their 2-cell-wide counterparts (⚪ → 🔍 and ⛔ → 🚫), bringing the entire icon set to a uniform terminal cell width. Increase the per-depth nesting indent and the continuation-line lead-in from 2 to 3 spaces each. Wire `compileCommand.ts` to import `ICON_SKIPPED_NA` from `reportRdy.ts` under a local alias `ICON_NO_CHANGES`. Migrate icon-using test assertions across three test files to reference imported constants instead of raw Unicode escape sequences.

### ♻️ Refactoring

- Extract shared `extractMessage` into `error-handling.ts` (#24)

  Consolidates 20 inline `error instanceof Error ? error.message : String(error)` occurrences across the `readyup` package into a single shared `extractMessage` utility in `src/utils/error-handling.ts`.

<!-- Generated by release-kit. Do not edit this file. Use .meta/changelog-overrides.json to override entries. -->
