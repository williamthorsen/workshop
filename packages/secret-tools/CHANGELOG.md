# Changelog

All notable changes to this project will be documented in this file.

## 0.5.1 — 2027-01-02

### 📦 Dependencies

- Bumped `@williamthorsen/launchd-agent` to 0.8.0

## 0.5.0 — 2026-12-31

### 🎉 Features

- Install an agent in launchd's user domain (#1224)

  Adds a `user`-domain option to `@williamthorsen/launchd-agent`, which lets a consumer install a per-user agent on a macOS account without a GUI login session, such as one used only over SSH. The other functions now look for an agent in both the `gui` and the `user` domain. An agent installed by version 0.6 or earlier is reloaded once at its next `installAgent`.

### 📦 Dependencies

- Upgrade eslint-config-typescript and json-schema-to-typescript to their latest majors (#1226)

  Upgrades `@williamthorsen/eslint-config-typescript` to 25.0.0 and `json-schema-to-typescript` to 18.3.0, and adapts the source to each new version. Applies the autofix of the newly enabled `no-unnecessary-type-annotations` rule, which removes redundant type annotations across the packages, and removes a compile option that `json-schema-to-typescript` 18 dropped while leaving memex's generated types unchanged.

## 0.4.2 — 2026-12-30

### 📦 Dependencies

- Bumped `@williamthorsen/launchd-agent` to 0.6.0

## 0.4.1 — 2026-12-28

### ♻️ Refactoring

- Moves code out of `repo-commands.ts`, `rotateSecret.ts`, and `createOnePasswordStore.ts` into `git-adapters.ts`, `rotate-steps.ts`, `resolveCreatingSecret.ts`, and `apiCredentialItem.ts`, which lets `revoke` import its address resolver without depending on the rotate module and merges the credential replacement that `setSecret` and `restoreSecret` each performed into `replaceCredential`. (#1158)

### 🧪 Tests

- Splits the browser route of the revoke tests into `run.revoke.browser.unit.test.ts` and the store's metadata cases into `createOnePasswordStore.metadata.unit.test.ts`, with the fixtures that the split files share in `test-utils/createRevokeWorld.ts` and `test-utils/storeFixtures.ts`. (#1158)

## 0.4.0 — 2026-12-25

### 🎉 Features

- Adds a 1Password backend to `thor-secret`, which keeps each secret as an API Credential item in a vault through the 1Password CLI (`op`) running as a service account, and which `set`, `get`, `has`, `delete`, and `run` use when `~/.config/thor-secret/config.yaml` sets `backend: 1password` or the command is given `--backend 1password`. (#1124)
- Adds the `thor-secret auth set`, `auth delete`, and `auth status` commands, which store, remove, and report the 1Password service account's token in the macOS keychain, and lets `OP_SERVICE_ACCOUNT_TOKEN` in the environment take precedence over the stored token. (#1124)
- Adds the `--expires`, `--issuer`, `--renewal-url`, and `--scope` options to `thor-secret set` on the 1Password backend, which record the secret's expiry in the item's own expiry field and the other values in its Metadata section, and keep any metadata that the command does not name. (#1126)
- Adds the `thor-secret list` command, which prints each secret in the 1Password vault with its expiry and the days left, soonest first, without its value; `--expiring <days>` keeps only the secrets that expire within that many days, and `--json` adds each secret's issuer, renewal URL, and scope. (#1126)
- Adds the `thor-secret consumer add` and `thor-secret consumer remove` commands, which record or remove a consumer on a secret's 1Password item, addressed as a GitHub Actions secret (`github:<owner>/<repo>/<NAME>`) or a Vercel environment variable (`vercel:<team>/<project>/<NAME>`). (#1127)
- Extends `thor-secret list` to print each secret's consumers under its row with the time of the last push, or `never`, and `behind` when the consumer was never pushed or was last pushed a different value, and fills the `consumers` array of `list --json` with each consumer's `address`, `pushedAt`, and `behind`. (#1127)
- Adds the `thor-secret push` command, which copies a secret's value to each recorded consumer through `gh secret set` or `vercel env add`, refuses a Vercel variable whose entries one write cannot replace, and records each successful push so that `list` no longer reports that consumer as behind. (#1128)
- Adds the `thor-secret expiry-check` command group on the 1password backend: `install` places a launchd agent that runs `expiry-check run` daily at 09:00 and at each login, `run` posts a macOS notification that names each secret due a warning (or one that names the failure when the check fails), `status` reports the agent and its programs, and `uninstall` removes the agent. (#1129)
- Adds the `expiry-check.lead-days` user-config key, which sets how many days before an expiry the check first warns (14 by default), after which it warns again at 7 days and 1 day left and on every day from the expiry date on. (#1129)
- Makes `thor-secret list` and `thor-secret expiry-check status` warn when the expiry check is installed on the Mac and has not completed for more than two days, which exposes a check that has stopped running. (#1129)
- Adds the `thor-secret capture` command, which clicks the element that creates a token in a browser page opened with remote debugging, reads the token from the page, and stores it in the macOS keychain or a 1Password vault, printing only the token's fingerprint. (#1136)
- Adds the `thor-secret rotate` command, which creates a Vercel token's successor with the old token's scope and lifetime through a Full Account token, either the secret itself or the one that `--with` names, stores it with its expiry, pushes it to each consumer, redeploys each consuming Vercel project, and records the old token's ID on the item as pending revocation. (#1137)
- Adds `thor-secret revoke`, which lists the tokens that a secret's item records as pending revocation and, with `--confirm <id>`, deletes that token through Vercel's API and removes it from the item, refusing while a consumer is behind the current value. (#1139)
- Changes the closing line of `thor-secret rotate` to name the `thor-secret revoke <secret> --confirm <id>` command that revokes the replaced token, with `--account` when the item has an account. (#1139)
- Adds a browser route to `thor-secret revoke` for an issuer without a revocation API, in which `--confirm <label>` with `--endpoint` and the page's selectors revokes the token in a browser that runs with remote debugging, and `--already-revoked` removes a pending label whose token the issuer no longer lists. (#1140)
- Adds `capture --label`, which records the label under which the new token was created and adds the label of the token that it replaces to the item's `pending revocation` field for `revoke` to revoke. (#1140)
- Adds `set --token-label` to record the label of a token that was stored without one, reports the label as `tokenLabel` in `list --json`, and makes `set` and `capture` refuse a write without a label over an item that records one. (#1140)
- Adds a `--username` option to `thor-secret set` and `thor-secret capture`, which writes a value, such as the ID of a key whose secret is the stored value, to the 1Password item's own username field and keeps the item's other fields. (#1144)
- Adds the `#username` suffix to a consumer address, which makes `push` and `rotate` copy the item's username to that consumer in place of its credential and makes `list` report the consumer as behind against the username. (#1144)
- Adds a proof step to `thor-secret rotate`: when an issuer's route defines a proof, it runs after the store and before any push, a failed proof makes `rotate` restore the item's previous value and metadata and then delete the new token, and the `--json` output reports the result as `proof` (`proved`, `failed`, or `null`). (#1146)
- Makes `thor-secret rotate` resume when a consumer is behind the stored value, as after a rotation that stopped once the successor was stored or for a newly added consumer, proving that value, pushing it to every consumer, and redeploying without creating a successor, and reports the resume in a `resumed` field of `--json` output. (#1147)
- Adds an `AWS SES` route to `thor-secret rotate` and `thor-secret revoke`, which create a new SES sending key for the IAM user named in the item's `Settings` section, prove it with a send to the SES mailbox simulator, and delete the previous key only when `revoke --confirm` names it. (#1149)
- Adds `thor-secret issue <service> --issuer <name> --setting <name>=<value>`, which creates a secret's first value through its issuer's route, stores it in a new 1Password item with its settings and username, records the issuer's other values for the same user as pending revocation, and proves it, with `--dry-run` to run every check without creating anything. (#1151)
- Adds the `consult-secret-handling-conventions` agent skill to the published `@williamthorsen/secret-tools` package, which directs an agent to look for a stored secret before asking the developer for one, to pass it to a command through `thor-secret run`, to rotate it through `thor-secret rotate`, and to ask the developer before deleting a secret or revoking or issuing a value. (#1156)

### ♻️ Refactoring

- Moves `rotate` and `revoke` off direct calls to Vercel's token API and onto an `IssuerRoute` interface, which a Vercel adapter implements, so that another issuer can be supported by adding a route rather than editing either command. (#1146)

## 0.3.1 — 2026-12-22

### 🐛 Bug fixes

- Fixes the issue that a SIGHUP, SIGINT, or SIGTERM sent to `thor-secret run` just after it started the command ended `thor-secret`, which left the command running and lost its exit status. (#1112)

## 0.3.0 — 2026-12-20

### 🎉 Features

- Adds `thor-secret run`, which sets each secret as an environment variable of the command after `--`, reading it from the keychain for `--env NAME=<service>[:<account>]` or from a shell command's stdout for `--env-from NAME=<command>`, so that the value never reaches stdout, stderr, or an argument vector. (#1091)

## 0.2.5 — 2026-11-22

### 📦 Dependencies

- Upgrade toolbelt packages (#996)

  Upgrades the `@williamthorsen/toolbelt.*` entries in the `pnpm-workspace.yaml` catalog to their latest versions and imports each symbol that the new releases promoted out of the `/candidate` subpath from its package root. It also corrects the toolbelt imports in the kit-testing example of ReadyUp's `authoring-kits.md` guide.

## 0.2.4 — 2026-11-17

### 🐛 Bug fixes

- Fixes the issue that `thor-secret` wrote its keychain failure message for exit code 3 without the `thor-secret:` prefix that its usage errors contain. (#962)

### ♻️ Refactoring

- Replaces the `EPIPE` handler copied into each `thor-*` entry point, and the prompt helpers copied into `thor-node` and `thor-npm`, with `ignoreBrokenPipes`, `readAnswer`, and `isAffirmative` from `@williamthorsen/toolbelt.cli`. (#949)
- Replaces the local `readStreamText` modules in `atlassian-tools` and `secret-tools` and their unit tests with the `readStreamText` export of `@williamthorsen/toolbelt.cli/candidate`. (#963)

## 0.2.3 — 2026-11-16

### 🐛 Bug fixes

- Fixes the issue that `thor-secret` reported a programming error, such as a `TypeError`, as a usage error that exits 2. (#907)
- Fixes the issue that `--version` reported a failure to resolve the CLI's own version as a usage error and exited 2, rather than exiting 1, the exit code that the help gives for an internal error. (#943)

### ♻️ Refactoring

- Moves each module's unexported functions, unchanged, into a name-sorted `// region | Helpers` block at the end of the module. (#908)

## 0.2.2 — 2026-11-15

### 🐛 Bug fixes

- Fixes the issue that an installed `thor-chrome`, `thor-demo`, `thor-git`, `thor-jira`, `thor-node`, `thor-npm`, `thor-repo`, `thor-secret`, or `overlay` reported an unanticipated error as `<bin>: failed to load: <message>` without stack frames, and now prints `<bin>: internal error: <message>` with the stack frames. (#876)

### ♻️ Refactoring

- Deletes the five identical copies of `createTextBuffer` and imports the one exported by `@williamthorsen/toolbelt.cli/candidate` in their place. (#861)

## 0.2.1 — 2026-11-12

### Notes

- Forced version bump.

## 0.2.0 — 2026-11-09

### 🎉 Features

- Upgrade toolbelt.cli to 0.8.0 (#744)

  Changes every `thor-*` binary to start a usage error with its own name, as `thor-npm: <message>`, in place of `Error: <message>`, and keeps the `Try '… --help'.` line that follows it. The change upgrades `@williamthorsen/toolbelt.cli` to 0.8.0, whose `runCli` prints the new prefix, and changes `thor-chrome`, which reports usage errors through its own renderer, to print the same prefix.

### 🧪 Tests

- Replaces the real-time sleeps in tests with waits that do not depend on wall time, a `setImmediate` yield in the `runRdy` and `readStreamText` tests and a wait for the stub upstream's close in the `speech-proxy` disconnect test, and disables `sky-pilot/no-real-time-sleep` at the two `chrome-tools` polling loops that wait on a real external process. (#742)

## 0.1.2 — 2026-10-26

### 📦 Dependencies

- Upgrades `vitest` and `@vitest/coverage-v8` from 4.1.12 to 5.0.5, and declares Vitest 5's required `vite` peer at 8.3.5 through the catalog in every workspace. (#632)

## 0.1.1 — 2026-10-17

### 📦 Dependencies

- Adds `vitest`, `@vitest/coverage-v8`, `typescript`, and `@williamthorsen/nmr` to the workspace catalog at the versions that the root `package.json` pinned, switches the root to `catalog:` for them, and declares `vitest` as a `catalog:` dev dependency in every package, plus `typescript` and `@williamthorsen/nmr` in `readyup`. (#602)

## 0.1.0 — 2026-10-11

### 🎉 Features

- Adds the `set`, `get`, `has`, and `delete` subcommands to `thor-secret`, which act on a keychain secret named by a service and an optional `--account`, and exit 1 when the secret is not stored, 2 on a usage error, and 3 when the keychain cannot be reached, as `tb-secret` does. (#530)

### 🏗️ Internal features

- Adds the `@williamthorsen/secret-tools` package with a `thor-secret` binary, which prints its help for `--help`, `-h`, or no arguments and exits with code 2 on any other argument, to hold the `tb-secret` port in #518. (#525)

<!-- Generated by release-kit. Do not edit this file. Use .meta/changelog-overrides.json to override entries. -->
