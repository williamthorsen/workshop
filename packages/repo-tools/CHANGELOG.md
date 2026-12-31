# Changelog

All notable changes to this project will be documented in this file.

## 0.14.3 — 2026-12-31

### 📦 Dependencies

- Upgrade eslint-config-typescript and json-schema-to-typescript to their latest majors (#1226)

  Upgrades `@williamthorsen/eslint-config-typescript` to 25.0.0 and `json-schema-to-typescript` to 18.3.0, and adapts the source to each new version. Applies the autofix of the newly enabled `no-unnecessary-type-annotations` rule, which removes redundant type annotations across the packages, and removes a compile option that `json-schema-to-typescript` 18 dropped while leaving memex's generated types unchanged.

## 0.14.2 — 2026-12-28

### ♻️ Refactoring

- Moves code out of `repo-commands.ts`, `rotateSecret.ts`, and `createOnePasswordStore.ts` into `git-adapters.ts`, `rotate-steps.ts`, `resolveCreatingSecret.ts`, and `apiCredentialItem.ts`, which lets `revoke` import its address resolver without depending on the rotate module and merges the credential replacement that `setSecret` and `restoreSecret` each performed into `replaceCredential`. (#1158)

## 0.14.1 — 2026-12-25

### 🐛 Bug fixes

- Fixes the issue that `@williamthorsen/repo-tools` declared `engines.node` as `>=24` while calling `path.posix.matchesGlob`, which Node provides only from 24.8.0, by raising the floor to `>=24.8.0`. (#1153)

## 0.14.0 — 2026-12-22

### 🎉 Features

- Adds the `thor-repo view <name>` command, which prints the named entry, merged across the base and the local registry, as one `label: value` line per declared field with `path` and `formerPaths` expanded, prints the fields as written under `--json`, and exits 1 unless exactly one entry in the registry has that name. (#1116)
- 🚨 **Breaking:** Changes `thor-repo list` to print a table with the columns NAME, PATH, VISIBILITY, RUNNER, STACK, and TAGS, showing each path as written in the registry and `-` for a missing value, in place of one absolute path per line. (#1116)

## 0.13.0 — 2026-12-13

### 🎉 Features

- Makes `thor-repo unregistered` report on stderr each registry entry whose `repo` is not in its owner's GitHub listing, as after a rename, and exit 1 when it reports one, skipping the entries of an owner that `gh` cannot list. (#1073)
- Adds a `staleEntries` field to the `UnregisteredResult` returned by `compareWithGitHub` and printed by `thor-repo unregistered --json`, and exports `StaleEntry`, the type of each element, which contains the entry's `repo` and, when the entry declares one, its `name`. (#1073)

## 0.12.1 — 2026-12-13

### ♻️ Refactoring

- Splits `registry/registry.ts` in `repo-tools` into `parse-tier.ts` for per-tier parsing and `write-registry.ts` for the write and save functions, with the unit tests and their shared fixtures split to match. (#1067)

## 0.12.0 — 2026-12-10

### 🎉 Features

- Exports `compareWithGitHub`, `createGhOwnerLister`, and `loadRegistryContents`, which returns the registry's entries together with its exemptions, from `@williamthorsen/repo-tools`, so that a consumer that bundles its code can produce the result of `thor-repo unregistered --json` without running the CLI. (#1060)
- Adds the option `localFile: false` to `loadRegistry` and `loadRegistryContents`, so that a caller can read the base registry without the machine's local tier. (#1060)

## 0.11.0 — 2026-12-10

### 🎉 Features

- Adds the `thor-repo unregistered` command, which lists through `gh` the repos of each owner that a registry entry names, prints each unarchived repo that the registry does not name, reports stale exemptions and owners that `gh` cannot list on stderr, and exits 1 on any finding. (#1056)
- Adds an optional `exempt` map to the registry format, which maps an `owner/name` repo to the reason that it stays out of the registry, and which a local tier extends or overrides per repo regardless of case. (#1056)

## 0.10.0 — 2026-12-08

### 🎉 Features

- Adds a local registry tier, `~/.config/repos.local.yaml` or the file that the new `--local-file` option names, which `list`, `scan`, `move`, `apply-moves`, and `portable compile` merge over the base registry by entry `name`, and to which `scan --write` and `move` write each field that the local entry declares. (#1051)
- Adds `thor-repo add --local`, which registers a clone in the local tier and creates the tier's file when it is missing. (#1051)
- Exports `loadRegistry` from `@williamthorsen/repo-tools`, which returns the registry's entries with the local tier merged over the base. (#1051)
- Limits the `live` guard of `--write` to the registry files that the write changes, so that a `scan --write` that changes nothing passes in a `live` worktree. (#1051)

## 0.9.0 — 2026-12-08

### 🎉 Features

- Adds the `thor-repo portable compile <index>` command, which records a candidate for each top-level entry of every `src/portable/` directory and a package for each publishable workspace package of the registered repositories, reports each repository whose entries would change, and writes the index only under `--write`. (#1043)
- Adds the `thor-repo portable search` command, which ranks the index's packages and portable-code candidates by the query words that their names and descriptions contain, shows where each result is (`name@version` to install, `repository:path@commit` to read), and marks a result that matches fewer than half of the query words as weak. (#1044)
- Adds the `thor-repo portable show` command, which prints one index record by name, or lists the `repository:path` of each entry when several share that name. (#1044)
- Adds three ways to name the index that both commands read, in order of precedence: the `--index` option, the `THOR_REPO_PORTABLE_INDEX` variable, and the `portableIndex` key of `~/.config/thor-repo/config.yaml`, each of which takes a local path or a GitHub file written `owner/name:ref:path`. (#1044)
- Adds `thor-repo portable report`, which lists the candidates (the units under a repository's `src/portable/`) that share a value export name with a candidate of another package or repository or with a published package, the value exports that lack a doc description, and the candidates that import code outside `portable/`, with `--duplicates`, `--missing-descriptions`, and `--outside-imports` to select lists and `--json` to print the result as JSON. (#1046)

### 🐛 Bug fixes

- Fixes the issue that `thor-repo portable compile` recorded every `#` subpath and path-alias import of a portable candidate as an import from outside `portable/`, which left a candidate that imported another candidate through such a specifier without a `requires` entry for it and without that candidate's runtime. (#1047)

## 0.8.0 — 2026-11-28

### 🎉 Features

- Starts each line that `thor-repo move` prints with a status (`CHANGE`, `INFO`, `BLOCK`, `FAIL`, or `WARN`), styled as `apply-moves` styles it, and replaces the closing summary on stderr with a `CHANGE` line on stdout for the registry write. (#1020)
- Adds a `--json` flag to `thor-repo move`, which prints the run's result as JSON on stdout (the moves, the registry write, the follow-ups, and the remaining references) and still prints the `BLOCK`, `FAIL`, and `WARN` lines on stderr. (#1020)

## 0.7.0 — 2026-11-27

### 🎉 Features

- Adds a status to the start of each line that `thor-repo apply-moves` prints (`CHANGE`, `INFO`, `BLOCK`, `FAIL`, `WARN`, or `PASS`), shown as emoji on a terminal and set by `THOR_REPO_OUTPUT_STYLE` to `plain`, `rich`, or `auto`, and replaces the "nothing to move" message with a `PASS` line. (#1017)
- Adds a `--json` flag to `thor-repo apply-moves`, which prints the run's result as JSON on stdout in place of the status lines and still prints the `BLOCK`, `FAIL`, and `WARN` lines on stderr. (#1017)

## 0.6.2 — 2026-11-16

### 🐛 Bug fixes

- Fixes the issue that `thor-repo add --write`, `scan --write`, and `move` wrote the registry whenever git failed to report its checkout's branch or its path did not resolve, which let them write a registry in a `live` worktree. (#917)
- Fixes the issue that `thor-repo` read the default registry from `/.config/repos.yaml` and expanded every `~/` path to `/` when `HOME` was unset or empty, and makes `add`, `apply-moves`, `list`, `move`, and `scan` fail with a message that asks for `--file` or names the `~` path that cannot be expanded. (#929)
- Fixes the issue that `thor-repo move` and `thor-repo apply-moves` renamed each moved worktree's Claude Code session directory under `/.claude/projects` when neither `CLAUDE_CONFIG_DIR` nor `HOME` was set, and makes them skip the renames and report the skip on stderr. (#929)
- Fixes the issue that the report of remaining references printed after a move left out the `~` forms of the old paths without saying so when `HOME` was unset or empty, and adds a problem to that report stating that those forms were not searched. (#929)

### ♻️ Refactoring

- Moves each module's unexported functions, unchanged, into a name-sorted `// region | Helpers` block at the end of the module. (#908)
- Declares `MoveOptions` in `move-report.ts` rather than in `runMove.ts`, and extracts the search for another registry entry whose normalized path is the move target into `findPathClaimant` in `registry.ts`, which `runMove` and `runApplyMoves` both call. (#918)
- Moves `runList`, `ListOptions`, and `CLONE_STATES` from `repo-commands.ts` into a new `runList.ts`, which leaves `repo-commands.ts` with the adapter wiring and the command tree. (#925)
- Renames the collections in `repo-tools`' move, scan, list, and reference-finding code and their tests so that each name ends with what the collection holds, such as the `MovePlan` field `relocated`, which becomes `relocatedWorktrees`, and the `MoveOutcome` field `completed`, which becomes `completedMoves`. (#927)
- Orders the exports and helpers in `repo-tools` source modules alphabetically, as the declaration-order rule of the layout conventions requires. (#931)

### 🧪 Tests

- Splits the `list`, `scan`, and `add` tests out of `repo-commands.unit.test.ts` into `list-command.unit.test.ts`, `scan-command.unit.test.ts`, and `add-command.unit.test.ts`, which share the fixtures in `test-utils/registry-fixtures.ts` and the `buildRegistryRunner` factory in `test-utils/registry-runner.ts` with `move-commands.unit.test.ts` in place of the two near-identical run helpers that each file kept before. (#925)
- Adds `initWithIndex` and `commitStaged` to `src/test-utils/git-fixture.ts` and replaces the hand-written `git init`, `git add`, `git commit`, and `execFileSync('git', ...)` calls in `repo-commands.tool.test.ts`, `git-clone.tool.test.ts`, and `registry.tool.test.ts` with the fixture's helpers. (#928)

## 0.6.1 — 2026-11-15

### 🐛 Bug fixes

- Fixes the issue that an installed `thor-chrome`, `thor-demo`, `thor-git`, `thor-jira`, `thor-node`, `thor-npm`, `thor-repo`, `thor-secret`, or `overlay` reported an unanticipated error as `<bin>: failed to load: <message>` without stack frames, and now prints `<bin>: internal error: <message>` with the stack frames. (#876)
- Fixes the issue that `overlay` and `thor-repo` printed their build-first message whenever any module imported by the built entry failed to resolve, and now print it only when the build output itself is missing. (#876)

## 0.6.0 — 2026-11-12

### 🎉 Features

- Makes `thor-repo move` and `thor-repo apply-moves` run `direnv allow` in each moved worktree that has an `.envrc` at its root, when direnv is installed, so that a moved `.envrc` doesn't need a manual `direnv allow` at its new path. (#828)
- Makes `thor-repo move` and `thor-repo apply-moves` rename each moved worktree's Claude Code session directory, under `$CLAUDE_CONFIG_DIR/projects` or else `~/.claude/projects`, to the name that Claude Code derives from the worktree's new path, and reports on stderr a directory whose new name is already taken, leaving it to be merged by hand. (#828)
- Makes `thor-repo move` and `thor-repo apply-moves` remove each former parent directory that the move leaves empty apart from a `.DS_Store`. (#828)

## 0.5.0 — 2026-11-12

### 🎉 Features

- Adds an optional, hand-asserted `prefix` field to registry entries, which `thor-repo list --json` emits and `thor-repo scan --write` keeps, and makes every `thor-repo` verb refuse a registry whose prefix is empty or contains whitespace or a period, or whose entries declare two prefixes that are equal regardless of case. (#824)

## 0.4.0 — 2026-11-12

### 🎉 Features

- Adds the `thor-repo move <name> <path>` command, which moves a registered clone and the worktrees beside it, repairs each worktree's link, sets the entry's `path`, appends the old path to the entry's new `formerPaths` field, and reports the remaining references to the old path in the registered clones and under each `--search` directory. (#820)
- Adds the `thor-repo apply-moves` command, which moves each clone found at one of its entry's `formerPaths` to the entry's `path` on a machine that does not have that path yet, and skips and reports an entry for which the move is ambiguous. (#820)

## 0.3.0 — 2026-11-09

### 🎉 Features

- Upgrade toolbelt.cli to 0.8.0 (#744)

  Changes every `thor-*` binary to start a usage error with its own name, as `thor-npm: <message>`, in place of `Error: <message>`, and keeps the `Try '… --help'.` line that follows it. The change upgrades `@williamthorsen/toolbelt.cli` to 0.8.0, whose `runCli` prints the new prefix, and changes `thor-chrome`, which reports usage errors through its own renderer, to print the same prefix.

## 0.2.3 — 2026-11-05

### 🐛 Bug fixes

- Fixes the issue that `thor-repo add` recorded the owner and name of an origin hosted outside `github.com` as `repo` and queried GitHub for it, so that such a clone now registers without `repo`, `visibility`, or `runner`. (#661)
- Fixes the issue that `thor-repo add` and `thor-repo scan` failed on a clone whose `git ls-files` output exceeds 1 MiB: `add` refused the clone with `cannot list the tracked files`, and `scan` listed it under `no clone on this machine`. (#686)
- Fixes the issue that `thor-repo add` and `thor-repo scan` hid the cause when git could not list a clone's tracked files: `add` now includes git's reason in its error, and `scan` reports the reason on stderr and keeps the entry's stack rather than listing the clone as absent. (#686)

### 📦 Dependencies

- Upgrade eslint-config-typescript to 20.2.0 (#692)

  Upgrades `@williamthorsen/eslint-config-typescript` from 20.1.3 to 20.2.0, which brings `eslint-plugin-unicorn` 79 and `typescript-eslint` 8.72.1, and edits the code across the packages to satisfy the rules that the new versions add. The most widespread of those rules is `unicorn/numeric-separators-style`, which now rejects a separator in a number of fewer than 5 digits, such as `1_000`.

## 0.2.2 — 2026-10-26

### 📦 Dependencies

- Upgrades `vitest` and `@vitest/coverage-v8` from 4.1.12 to 5.0.5, and declares Vitest 5's required `vite` peer at 8.3.5 through the catalog in every workspace. (#632)

## 0.2.1 — 2026-10-17

### 🐛 Bug fixes

- Fixes the issue that `thor-repo scan --write` and `thor-repo add` wrote a `stack` list longer than 80 columns with one item per line and folded a long value onto a second line, even in an entry that the write did not change. (#611)

### ♻️ Refactoring

- Rewrites the code reported by the new `unicorn` rules, for example by replacing nested loop branches with `continue` and by removing parameters that no caller varies. (#607)
- Splits `compileCommand`, `listCommand`, and `verifyCommand` in `readyup`, `bin/run.ts` in `nodejs-tools`, and `repo-commands` in `repo-tools` into modules by responsibility, and moves the types and helpers that those modules share into leaf modules such as `thor-node-result.ts` and `verb-run.ts`, so that each file falls under the `max-lines` ceiling. (#609)

### 📦 Dependencies

- Adds `vitest`, `@vitest/coverage-v8`, `typescript`, and `@williamthorsen/nmr` to the workspace catalog at the versions that the root `package.json` pinned, switches the root to `catalog:` for them, and declares `vitest` as a `catalog:` dev dependency in every package, plus `typescript` and `@williamthorsen/nmr` in `readyup`. (#602)

## 0.2.0 — 2026-10-17

### 🎉 Features

- Adds the registry fields `visibility` and `runner` to `thor-repo`. `thor-repo scan` and `thor-repo add` derive them from GitHub through `gh`, and `runner` is the label selected by the repo's `CI_RUNS_ON` Actions variable. (#596)
- Adds a warning from `thor-repo scan` about a public repo whose `runner` is set, because a self-hosted runner must not run a fork's pull request. (#596)
- Adds the `--visibility <public|private>` and `--runner <label>` filters to `thor-repo list`. (#596)
- Adds `--clone <present|absent|all>` to `thor-repo list` and makes `present` the default, so that `list` omits the entries whose clone is absent from this machine. (#596)
- Adds the stack names `docker`, `go`, `neon`, `playwright`, `postgres`, and `shellspec`, which `thor-repo scan` detects from a repo's tracked files and `thor-repo list --stack` accepts. (#596)

## 0.1.0 — 2026-10-11

### 🎉 Features

- Adds the `thor-repo` commands `list`, `scan`, and `add`, which print the repos selected from `~/.config/repos.yaml` by tag or stack, report each entry whose stack differs from what its clone's tracked files signal, and print the entry that registers a clone, writing to the registry only under `--write`. (#528)

### 🏗️ Internal features

- Renames the unreleased `repos` package to `@williamthorsen/repo-tools` and its binary from `repos` to `thor-repo`, without changing what the scaffolded binary does. (#523)

<!-- Generated by release-kit. Do not edit this file. Use .meta/changelog-overrides.json to override entries. -->
