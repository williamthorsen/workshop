# Changelog

All notable changes to this project will be documented in this file.

## 0.5.1 — 2027-01-02

### 🐛 Bug fixes

- Fixes the issue that memex read the backslash of a table-escaped link such as `[[target\|label]]` as part of the target, which `memex store check` then reported as an unresolved reference. (#1248)
- Fixes the issue that `memex store fix` added a label to a link on a table row, including a table inside a blockquote or a callout, with a bare `|` that ended the cell, and makes it report a target title that contains a `|` there as `label-not-written`. (#1248)

## 0.5.0 — 2026-12-31

### 🪦 Removed

- 🚨 **Breaking:** Removes the deprecated flat command names `memex init`, `check`, `fix`, `new`, `get`, `list`, `referrers`, and `find`, which now exit with a usage error (exit 2) instead of running the noun-first command. (#1222)

### 📦 Dependencies

- Upgrades `json-schema-to-typescript` from 17.0.2 to 18.3.0 and removes the `format` option, which version 18 dropped, from `renderCoreRecordTypes`; the regenerated `core-records.ts` is identical. (#1226)

## 0.4.0 — 2026-12-30

### 🎉 Features

- Exports `findStoreRoot` from `@williamthorsen/memex`, which returns the nearest directory at or above a starting path that contains a store's `store.yaml`, or `undefined`, by the same rule that the `memex` CLI uses. (#1205)

### 🐛 Bug fixes

- Fixes the issue that `@williamthorsen/memex` failed with `ENOENT` when it opened, listed, or wrote a store from inside a single-file bundle, by embedding the core schemas in the package's code instead of reading them from `schemas/v1/` at run time. (#1216)

### ♻️ Refactoring

- Moves the `record`, `store`, and `task` command groups of the memex CLI out of `src/bin/run.ts` into their own modules, with a shared `writeOutput.ts`, which brings `run.ts` under eslint's `max-lines` limit without changing any command's behavior or help output. (#1202)

## 0.3.0 — 2026-12-29

### 🎉 Features

- 🚨 **Breaking:** Replaces the `deadline` core record type with `task`, whose optional `due-at` lets a store record something to be done without a due date, and whose `status` is `open`, `done`, or `cancelled`, with an optional `progress` (`in-progress`, `waiting`, or `paused`) while the task is open. (#1194)
- 🚨 **Breaking:** Exports the `TaskFields` type from `@williamthorsen/memex` in place of `DeadlineFields`. (#1194)
- Makes `memex init` declare `task` rather than `deadline` among the default record types of a new store. (#1194)
- Adds `StoreSet.findByContact(kind, value)` and the `memex find --contact <kind> --value <value>` lookup, which return the entities that have a contact of that kind with exactly that value. (#1195)
- Adds an optional `kind` argument to `StoreSet.findByExternalRef` and a `--ref-kind` option to `memex find`, which narrow an external-ref lookup to refs of that kind and so tell apart two items that share a `ref`, such as a Gmail thread and its first message. (#1195)
- Adds the `memex task list` command, which prints the open tasks of the store that contains the working directory ordered by their `due-at`, marks a task overdue once its timestamp, date, month, or year has passed in full in UTC, and lists the tasks without a readable `due-at` last. (#1198)
- Adds the `StoreSet.openTasks(at?)` method, which returns the open tasks of the opened stores ordered by due date, each as an exported `OpenTask` that states whether the task is overdue at the given moment, by default the current time. (#1198)
- Groups the `memex` commands noun-first, with `init`, `check`, and `fix` under `memex store` and `create`, `view`, `list`, `referrers`, and `find` under `memex record`, and uses these forms in the help text and in the messages that `memex` prints. (#1201)

### 🗑️ Deprecated

- Deprecates the flat commands `memex check`, `find`, `fix`, `get`, `init`, `list`, `new`, and `referrers`, which still run as their grouped commands but print a warning on stderr and are left out of help until a later release removes them. (#1201)

## 0.2.1 — 2026-12-29

### 🐛 Bug fixes

- Fixes the issue that `createRecord` and a store's `create`, `supersede`, and `update` appended a trailing newline to the body of a record whose type or kind `store.yaml` declares `verbatim`, so that a digest computed over the body that the caller passed no longer matched the stored body. (#1193)

## 0.2.0 — 2026-12-29

### 🎉 Features

- Adds the `memex init [<path>]` command, which writes a new store's `store.yaml` with the required `--title` and `--scope`, the directory's name as `id`, `private` visibility, the supported `spec-version`, and the four core record types, unless `--id`, `--visibility`, or `--types` sets them, and which does not write the file when validation reports an error. (#1173)
- Widens the `date` of an `event` or a `document`, and the `from` and `to` of an entity's relation, in the memex v1 schemas to accept a UTC timestamp (`YYYY-MM-DDTHH:MM:SSZ`), a calendar date (`YYYY-MM-DD`), a month (`YYYY-MM`), or a year (`YYYY`), and defines a day, a month, or a year as its whole span in UTC. (#1176)
- Adds an optional `end` field to the memex `event` record, which takes the same forms as `date`, so that an `end` of `2026-03` states an event that runs through March. (#1176)
- Adds the `deadline` core record type, which declares what is due as `kind`, its `due` date, a `status` of `open`, `met`, `missed`, or `waived`, the `met-by` records that a `met` status requires, and optional `participants`, together with its JSON Schema and the exported `DeadlineFields` type. (#1177)
- Adds `deadline` to the record types that `memex init` declares in a new store's `store.yaml` when `--types` is not given. (#1177)
- Adds a boolean `verbatim` setting to a record type and to a kind in `store.yaml`, with which `check`, `create`, `memex fix`, `links()`, and `referrers()` ignore the body links of a record of that type or kind, and a kind's value takes precedence over its type's. (#1179)
- Renames the `slug` setting of a record type in `store.yaml` to `has-slug`, which keeps the same meaning and the default of `true`: With `false`, a record's file is `<ulid>.md` and a reference to it is the bare ULID. (#1180)
- Adds the unknown key's name to the end of a `memex check` schema finding for `store.yaml`, as in `/record-types/assertion must NOT have additional properties: slug`, which previously named only the object that contains the key. (#1180)

## 0.1.0 — 2026-12-28

### 🎉 Features

- Adds the version-1 JSON Schemas of the memex format for `store.yaml`, the fields that all records share, and the four core record types (assertion, document, entity, and event), exported at `@williamthorsen/memex/schemas/*`, together with the `AssertionFields`, `DocumentFields`, `EntityFields`, and `EventFields` types generated from them. (#1165)
- Adds `openStores`, which loads one or more stores from a directory, the git index (`readGitIndex`), or a git tree (`readGitTree`) and returns a `StoreSet` that looks up records by id, identifier, or external reference and lists the links to and from each record. (#1165)
- Adds `Store.validate` and `StoreSet.validate`, which check each record against the schema composed for its record type and kind and report unresolved references, duplicate ids, identifiers, and slugs, filenames that do not match the id, and the other breaks of the format as findings, then run the caller's own store checks. (#1165)
- Adds `Store.create`, `Store.update`, and `Store.supersede`, which validate a record and write it only when it is valid, and `createRecord`, which appends a record to a large store without opening it; a store opened from a `FileSource` is read-only. (#1165)
- Adds the `memex check` command, which validates the store that contains the working directory, or several stores named together so that references between them resolve, reads the git index under `--staged` or a commit under `--tree <rev>`, prints the findings as JSON under `--json`, and exits 1 when a finding is an error. (#1168)
- Adds an optional `storeId` to `Finding`, which `StoreSet.validate` sets to the id of the store whose file the finding concerns, because a finding's `path` is relative to that store's root. (#1168)
- Adds the `memex new <record-type>` command, which builds a record from `--title`, `--kind`, `--dir`, `--slug`, and a Markdown record that `--from` reads from a file or from stdin, writes it to the store that contains the working directory only when validation does not report any error, and prints the new file's path, or the path and id as JSON with `--json`. (#1169)
- Adds the `memex get`, `memex list`, `memex referrers`, and `memex find` commands, which print a record by its ULID or filename stem, list records by record type, kind, and tag, list the records that reference a given one, and find records by an identifier or an external ref. (#1170)
- Adds the `memex fix` command, which repairs in place the references of the records at or under a path by resolving bare slugs, rewriting stale slugs, and adding the target's title as the label of an unlabeled body link, and which `--dry-run` runs without writing anything. (#1170)

### 🏗️ Internal features

- Adds the `@williamthorsen/memex` library package as an empty scaffold that does not export anything, and registers `memex` as a commit scope and `scope:memex` label alongside the repo's other packages. (#1164)

### 📚 Documentation

- Adds `packages/memex/docs/design.md`, the draft design for memex, which describes the store layout, the `store.yaml` configuration, the record types, and the planned library and CLI, and lists the open questions. (#1164)

<!-- Generated by release-kit. Do not edit this file. Use .meta/changelog-overrides.json to override entries. -->
