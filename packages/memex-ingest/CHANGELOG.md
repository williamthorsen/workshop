# Changelog

All notable changes to this project will be documented in this file.

## 0.4.1 — 2027-01-02

### 📦 Dependencies

- Bumped `@williamthorsen/memex` to 0.5.1

## 0.4.0 — 2027-01-01

### 🎉 Features

- Add the calibrate command (#1240)

  Adds the `thor-decide calibrate` command to `@williamthorsen/decision-tools`, which derives a skip threshold for a yes-no question from examples labelled by whether the consumer must act on each, and reports the threshold for each number of tolerated misses together with the share of examples that it skips and the 95% upper bound on the miss rate that the count of positive examples supports.

- Adds the `run --examples <path>` option, which turns the triage off, records a calibration example for each group that the judge judges, labelled by whether the judge returned a `create`, `update`, or `propose` action, and merges the examples by id into the JSON Lines file that `thor-decide calibrate --examples` reads. (#1241)
- Adds the `memex-ingest triage question` command, which prints the triage question as the JSON question file that `thor-decide calibrate --question` reads. (#1241)
- Adds the `run --verdicts <path>` option, which replays each group's recorded actions in place of the judge and ignores the config's `budget`, so that `run --examples --dry-run` builds examples from groups already judged without a model call. (#1241)
- Adds an `examples` option to `runIngest`, which passes each judged group's calibration example to a caller-supplied `record` callback, and a `budget` option that replaces the config's `budget`, and exports the `CalibrationExample` and `ExamplesOptions` types. (#1241)

### 📚 Documentation

- Adds the recommended triage threshold of 0.024 for `openjev-mlx-4bit` to `packages/memex-ingest/docs/design.md`, with the sample on which it rests and a link to the calibration report, and sets the example config's `triage.model` and `triage.threshold` to those values. (#1242)

## 0.3.0 — 2027-01-01

### 🎉 Features

- Adds retries with truncated exponential backoff and jitter to the Gmail source for a request that Gmail refuses with a 429, a per-minute rate-limit 403, or a 5xx, and makes its concurrent requests wait out one shared cooldown after a refusal, so that a backfill slows to the rate that Gmail accepts instead of failing. (#1236)
- Adds an optional `reason` property to `GmailApiError`, which holds the reason that Gmail's error body states, such as `rateLimitExceeded`, and which the error message shows in parentheses after the HTTP status. (#1236)
- Adds an optional `triage` block to `ingest/config.yaml`, with which `memex-ingest run` asks a local decision-model server to score each group, skips the judge for a group that scores below `threshold`, still judges a group that the model cannot score, and lists each skipped group with its score in the run report. (#1238)
- Adds a `triage` option to `runIngest`, which accepts a `Triage` such as the one that `createDecisionTriage` returns and reports the skipped and unscored groups in the new `triageSkips` and `triageFailures` fields of `IngestReport`. (#1238)

### 🐛 Bug fixes

- Fixes the issue that the Gmail source reported a read as unreadable with zero items when Gmail refused a request for its quota; a 429, or a 403 whose reason is `rateLimitExceeded`, `userRateLimitExceeded`, or `dailyLimitExceeded`, now makes the read incomplete at every stage. (#1236)

## 0.2.1 — 2026-12-31

### 📦 Dependencies

- Bumped `@williamthorsen/memex` to 0.5.0

## 0.2.0 — 2026-12-31

### 🎉 Features

- Adds `createClaudeJudge`, which judges each group of new items in one Claude call, with the system prompt cached and the reply constrained by a JSON schema to a list of actions. (#1217)
- Makes `memex-ingest run` judge each group with Claude, using the model that the new `judge.model` key of `ingest/config.yaml` names (`claude-opus-5-5` by default) and a credential from `ANTHROPIC_API_KEY` or an `ant auth login` profile, and exit 1 with the API's message when a call fails. (#1217)
- Adds a `judgeFailures` list to the `memex-ingest run` report, which names each group for which the judge throws `JudgeOutputError`, as the Claude judge does for a refusal, a truncated reply, or output that is not a valid list of actions, and makes `run` print that group on stderr and leave its items for the next run rather than end the run. (#1217)
- Adds the `run-memex-ingest` agent skill to the `@williamthorsen/memex-ingest` package, which writes a store's `ingest/config.yaml` from its `store.yaml`, checks the config without a model call, runs an ingestion only with the developer's approval, and maps a run's report and exit code to a cause and a next step. (#1218)
- Adds the `memex-ingest auth gmail <account> [--client <path>]` command, which runs Google's OAuth flow for installed apps with the `gmail.readonly` scope, checks that the granted mailbox is `<account>`, and stores the OAuth client and refresh token in the macOS keychain under the service `memex-ingest.gmail`. (#1220)
- Adds Gmail sources to `memex-ingest run`, which reads each mailbox that a `sources` entry in `ingest/config.yaml` declares with `type: gmail` and an `account`, refreshes the mailbox's access token from the credential that `memex-ingest auth gmail` stored, and does not need `--feed` when such a source is configured. (#1221)
- Extends the `run-memex-ingest` agent skill to cover Gmail sources: authorizing each mailbox with `memex-ingest auth gmail`, a config check that does not read any configured mailbox, and a diagnosis of a Gmail source's failures. (#1221)

## 0.1.0 — 2026-12-30

### 🎉 Features

- Adds `runIngest`, which reads each source, skips the items covered by the source's watermark, drops items from excluded senders, and passes each group of new items to the judge until the config's `budget` is spent, then records each source's cursor, watermark, and read time in `ingest/state.json`. (#1204)
- Adds `createFeedSources`, which builds the sources for `runIngest` from a JSON Lines feed and throws a `FeedError` that names the line number when any line of the feed is invalid. (#1204)
- Adds `readIngestConfig`, which reads a store's `ingest/config.yaml`, applies defaults, and throws an `IngestConfigError` that lists every violation when the file is missing, unparseable, or invalid. (#1204)
- Adds the state lock `ingest/state.lock`, with which `runIngest` throws a `StateLockHeldError` while another run holds the state, and replaces a lock whose holder ran on the same host and has stopped running. (#1204)
- Adds the `memex-ingest` command, whose `state show [--json]` prints each source's cursor, watermark, and read time, and whose `run --feed <path|-> [--source <id>]` runs the ingestion loop over a feed and reports per source, refusing to start with exit 2 because this release does not include a judge. (#1205)
- Adds `createGmailSource`, a source that reads one Gmail mailbox through the Gmail REST API with an OAuth access token that the caller supplies and gives the judge each message's sender and text, leaving out quoted history, the signature, and the content of attachments. (#1207)
- Adds the `exact` field to `SourceRead`, with which a source declares that its items are exactly those added since its cursor, so that the run treats an item as new unless the watermark lists its id, whatever the item's time. (#1207)
- Adds a second parameter to `Source.read`: the watermark with which the ingestion loop filters the source's items, which equals the configured start when the source does not have a state entry yet. (#1207)
- Adds the `exclude-labels` config key, which drops an item before it reaches the judge when any of its labels matches an entry, ignoring case. (#1207)
- Makes `runIngest` write the judge's `create` and `update` actions through memex for the record types and kinds listed by the new `kinds`, `evidence`, and `context` keys of `ingest/config.yaml`, with each record citing an evidence record of its items, and stops it from judging an item that already has an evidence record. (#1211)
- Defines the `JudgeRequest` that `runIngest` passes to the judge, which contains the group, the related records gathered from the store in priority order up to `context.max-records`, and each writable kind with its allowed actions and composed schema. (#1211)
- Adds a `dryRun` option to `runIngest` and a `--dry-run` flag to `memex-ingest run`, which write the judge's records into a temporary copy of the store and report them, leaving the store and `ingest/state.json` unchanged. (#1211)
- Adds the recorded, written, proposed, and rejected columns to each source's line of `memex-ingest run` output, and the `writes`, `proposals`, `rejections`, `contextOmitted`, and `dryRun` keys to its JSON report. (#1211)
- Adds commits to `runIngest` and `memex-ingest run`, which commit each group's records with `ingest/state.json` as advanced through that group and refuse to start when the store is outside a git work tree or `ingest/state.json` has uncommitted changes. (#1214)
- Makes `memex-ingest run` restore a group whose files fail memex's validation, which leaves the group for the next run to judge again, and reject an `update` action whose record file has uncommitted changes. (#1214)
- Adds `committed` and `restored` lines on stderr and the `commits` and `restorations` fields of the `--json` report to the output of `memex-ingest run`, which name each commit and each restored group. (#1214)
- Exports the `Committer` interface, its git implementation `createGitCommitter`, and `IngestCommitError`, and adds a `committer` to the effects of `runIngest`, through which a caller replaces git as the store's version control. (#1214)
- Adds the `after-commit` config key, a command written as a list of arguments, such as `[git, push, --quiet]`, which `memex-ingest run` runs without a shell in the store's directory after each commit and which ends the run with exit 1, keeping the commit, when it fails or runs past 10 minutes. (#1215)

## 0.0.1 — 2026-12-29

### 🏗️ Internal features

- Adds the empty `@williamthorsen/memex-ingest` package, whose `src/index.ts` exports nothing because `nmr-compile` rejects a package without inputs, and registers its `scope:memex-ingest` label and its listing in the README and `AGENTS.md`. (#1196)

### 📚 Documentation

- Adds `packages/memex-ingest/docs/design.md`, which states the package's purpose, non-goals, loop, store files, the `Source`, `Judge`, and `StoreSet` seams, its CLI, its decisions with their reasons, and two open questions about credentials and judgment provenance. (#1196)

<!-- Generated by release-kit. Do not edit this file. Use .meta/changelog-overrides.json to override entries. -->
