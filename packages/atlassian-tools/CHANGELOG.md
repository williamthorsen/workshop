# Changelog

All notable changes to this project will be documented in this file.

## 0.5.0 — 2026-12-17

### 🎉 Features

- Lets `thor-jira repo set <key>` without repos record the working directory's repo under the name that `issue list` resolves for it, and makes the command fail with a usage error in a directory that does not resolve to a repo name. (#1081)
- Adds `thor-jira repo rename <old> <new>`, which replaces a repo name in every work item record of the ledger and keeps a single name in a record that lists both. (#1081)

### 🐛 Bug fixes

- Makes `thor-jira issue list` without `--repo` default to the name under which `thor-repo list` registers the working directory's clone, which a linked worktree shares with its main clone, rather than to the last path segment of `origin`, which it now uses only for an unregistered clone. (#1081)

## 0.4.0 — 2026-12-14

### 🎉 Features

- Makes `thor-jira issue list` read a repo URL (https or SSH, with or without `.git`) in the repo field or in the ledger as its last path segment, and show that name in REPOS rather than the whole URL. (#1077)
- Extends `thor-jira issue list --repo` to select the work items whose repo field holds the repo's URL, matching through `~` on the repo name when the field supports `~`, and otherwise through `in` or `=` on the https URLs of the `origin` remote of the working directory or of a registered clone. (#1077)

### 🐛 Bug fixes

- Fixes the issue that `thor-jira issue list` exited 1 with a stack trace after printing its listing when it could not write the repos found through the `repoFieldId` field or local worktrees to the ledger, and makes it exit 0 with a note on stderr that states why the repos were not recorded. (#1076)

## 0.3.0 — 2026-12-13

### 🎉 Features

- Adds the `thor-jira repo set` and `thor-jira repo show` commands, which record and print the repos of a work item in a ledger on the local machine at `~/.config/thor-jira/work-item-repos.json` without writing anything to Jira. (#1068)
- Adds a repo column between the status and summary columns of `thor-jira issue list`, which lists each work item's recorded repos and is left out when none of the listed work items has a repo. (#1068)
- Changes `thor-jira issue list` to print a table with a header row, in which each work item shows its key, summary, status, parent, open blockers, repos, and age, and a ☂ after the key marks a work item that has children. (#1069)
- Adds `--repo <name>` to `thor-jira issue list`, which lists only the work items for which the local ledger records that repo, and makes the repo named by the working directory's `origin` remote the default, with `--repo all` listing every work item. (#1070)
- Fills the REPOS column of `thor-jira issue list` for a work item that the ledger lacks, from the custom field that the spec's `repoFieldId` names or else from the worktrees of the repos that `thor-repo list` reports, whose branch encodes the work item's key, and records those repos in the ledger. (#1071)
- Extends `issue list --repo` to select work items through the repo field (by `=` when Jira supports it for the field, else by `~`) and through the local worktrees as well as the ledger, which means that a listing can contain fewer work items than `--limit`, because rows whose repos do not include the repo are dropped. (#1071)

## 0.2.6 — 2026-12-08

### ♻️ Refactoring

- Brings the code into line with the new lint findings by folding optional positional parameters of internal functions and test helpers into options objects, replacing `String#match` with `RegExp#exec`, and passing `error` instead of the deprecated `message` to a zod refinement. (#1049)

## 0.2.5 — 2026-11-22

### 📦 Dependencies

- Upgrade toolbelt packages (#996)

  Upgrades the `@williamthorsen/toolbelt.*` entries in the `pnpm-workspace.yaml` catalog to their latest versions and imports each symbol that the new releases promoted out of the `/candidate` subpath from its package root. It also corrects the toolbelt imports in the kit-testing example of ReadyUp's `authoring-kits.md` guide.

## 0.2.4 — 2026-11-17

### 🐛 Bug fixes

- Fixes the issue that `thor-jira configure-project --seed-backlog` sent and printed malformed JQL when the status name contained a double quote or a backslash. (#960)
- Fixes the issue that `thor-jira` wrote its failure messages for exit codes 3 (keychain unavailable), 4 (request rejected by Jira), and 6 (Jira unreachable) without the `thor-jira:` prefix that its usage errors contain. (#962)

### ♻️ Refactoring

- Replaces the `EPIPE` handler copied into each `thor-*` entry point, and the prompt helpers copied into `thor-node` and `thor-npm`, with `ignoreBrokenPipes`, `readAnswer`, and `isAffirmative` from `@williamthorsen/toolbelt.cli`. (#949)
- Splits the reconciliation in `configure-project` into `reconcileProject`, which reports each completed step as a typed value and does not write any output, and `renderConfigureStep`, which composes the lines that the command prints for each step. (#961)
- Replaces the local `readStreamText` modules in `atlassian-tools` and `secret-tools` and their unit tests with the `readStreamText` export of `@williamthorsen/toolbelt.cli/candidate`. (#963)
- Splits `src/bin/subcommand-support.ts` into one module per concern (`RunEffects.ts`, `reportFailures.ts`, `createDeferredStore.ts`, and `stripOneTrailingNewline.ts`), moves `succeed` into `authCommand.ts`, and stops exporting the exit codes that only `reportFailures.ts` uses. (#964)

### 🧪 Tests

- Moves the `createFakeRequest.ts` and `projectConfiguration.ts` test helpers from `src/test-utils/` into `src/bin/test-utils/`, the nearest common ancestor of every test and helper that imports them. (#965)
- Builds the `POST /rest/api/3/workflows` response in `buildProjectRoutes` from `buildStatus` and `buildWorkflow` in `projectConfiguration.ts`, and removes the private `buildProjectWorkflow` and the inline status objects that duplicated those builders. (#965)
- Adds a `renderTestPlan` helper to `renderPlan.unit.test.ts` and routes every test's `renderPlan` call through it, so that each test body states only the plan entries and render options that it varies. (#966)

## 0.2.3 — 2026-11-16

### 🐛 Bug fixes

- Fixes the issue that `thor-jira` reported an error that it did not recognize, such as a defect in the tool, as a usage error that exits 2 with a pointer to help, instead of passing it to the crash handler. (#907)
- Fixes the issue that `--version` reported a failure to resolve the CLI's own version as a usage error and exited 2, rather than exiting 1, the exit code that the help gives for an internal error. (#943)

### ♻️ Refactoring

- Moves each module's unexported functions, unchanged, into a name-sorted `// region | Helpers` block at the end of the module. (#908)

## 0.2.2 — 2026-11-15

### 🐛 Bug fixes

- Fixes the issue that an installed `thor-chrome`, `thor-demo`, `thor-git`, `thor-jira`, `thor-node`, `thor-npm`, `thor-repo`, `thor-secret`, or `overlay` reported an unanticipated error as `<bin>: failed to load: <message>` without stack frames, and now prints `<bin>: internal error: <message>` with the stack frames. (#876)

## 0.2.1 — 2026-11-12

### Notes

- Forced version bump.

## 0.2.0 — 2026-11-09

### 🎉 Features

- Upgrade toolbelt.cli to 0.8.0 (#744)

  Changes every `thor-*` binary to start a usage error with its own name, as `thor-npm: <message>`, in place of `Error: <message>`, and keeps the `Try '… --help'.` line that follows it. The change upgrades `@williamthorsen/toolbelt.cli` to 0.8.0, whose `runCli` prints the new prefix, and changes `thor-chrome`, which reports usage errors through its own renderer, to print the same prefix.

### 🧪 Tests

- Replaces the real-time sleeps in tests with waits that do not depend on wall time, a `setImmediate` yield in the `runRdy` and `readStreamText` tests and a wait for the stub upstream's close in the `speech-proxy` disconnect test, and disables `sky-pilot/no-real-time-sleep` at the two `chrome-tools` polling loops that wait on a real external process. (#742)

## 0.1.3 — 2026-11-05

### 📦 Dependencies

- Upgrade eslint-config-typescript to 20.2.0 (#692)

  Upgrades `@williamthorsen/eslint-config-typescript` from 20.1.3 to 20.2.0, which brings `eslint-plugin-unicorn` 79 and `typescript-eslint` 8.72.1, and edits the code across the packages to satisfy the rules that the new versions add. The most widespread of those rules is `unicorn/numeric-separators-style`, which now rejects a separator in a number of fewer than 5 digits, such as `1_000`.

## 0.1.2 — 2026-10-26

### 📦 Dependencies

- Upgrades `vitest` and `@vitest/coverage-v8` from 4.1.12 to 5.0.5, and declares Vitest 5's required `vite` peer at 8.3.5 through the catalog in every workspace. (#632)

## 0.1.1 — 2026-10-17

### 📦 Dependencies

- Adds `vitest`, `@vitest/coverage-v8`, `typescript`, and `@williamthorsen/nmr` to the workspace catalog at the versions that the root `package.json` pinned, switches the root to `catalog:` for them, and declares `vitest` as a `catalog:` dev dependency in every package, plus `typescript` and `@williamthorsen/nmr` in `readyup`. (#602)

## 0.1.0 — 2026-10-11

### 🎉 Features

- Adds the `tb-jira` commands to `thor-jira`: `auth` stores, removes, and reports the Jira API token in the macOS keychain, `issue list` lists a project's work items, and `configure-project` reconciles a Jira Cloud project's statuses, workflow transitions, and board features against `jira-project-spec.json`, with a `--dry-run` preview. (#532)

### 🏗️ Internal features

- Adds the `@williamthorsen/atlassian-tools` package with a `thor-jira` binary, which prints its help for `--help`, `-h`, or no arguments and exits with code 2 on any other argument, to hold the `tb-jira` port in #520. (#527)

<!-- Generated by release-kit. Do not edit this file. Use .meta/changelog-overrides.json to override entries. -->
