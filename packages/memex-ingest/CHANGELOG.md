# Changelog

All notable changes to this project will be documented in this file.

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
