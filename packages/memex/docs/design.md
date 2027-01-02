# memex: design

Status: Version 1 of the format, the library, and the CLI is implemented; the web app is not. The open questions at the end are the ones on which a decision is still needed.

## Purpose

memex is a standard format for a store of linked records, kept as plain files in a git repository, and a TypeScript library and CLI that read, write, and validate such a store. The name is Vannevar Bush's, from "As We May Think" (1945): "a device in which an individual stores all his books, records, and communications". The links between records play the part of his associative trails.

One format serves two kinds of store:

- **Knowledge stores:** notes of what is known, written by a person or an agent.
- **Records stores:** the people and organizations that one deals with, what happened and when, what is to be done and whether it was done, and the documents that prove it.

Because both kinds share the format, one toolset works across all of them, and a record in one store can link to a record in another.

## Non-goals

- **Not a database.** A store is files that a person can read, diff, and review in a pull request. A query index, if one is ever needed, is derived from the files and disposable.
- **Not a ledger.** Money is kept in the books. A record points to an entry in the books and never replaces it.
- **Not a domain model.** The format defines five general record types. The kinds and fields of a particular domain, such as corporate filings, belong to the stores that use them.
- **Not a secret store.** A record never contains sensitive personal data, such as a government ID number or a birthdate.

## Format

### Store layout

```text
store.yaml
records/
  people/
    jane-doe--01JF8Z6Q4M9W1T3Y5B7C2D0E8G.md
  accounts/
    example-co/
      example-co--01JF8ZA3H5K7M9P1R3T5V7X9Z1.md
      events/
        annual-filing--01JF8Z9K2P4R6S8T0V2X4Z6B8D.md
      todo.md         # a sidecar file, declared in store.yaml
schemas/              # store-local types and overlays, when the store declares any
files/                # attachments, such as signed PDFs
```

- A store is a directory, normally a git repository, that contains only data and configuration. It does not need a `package.json`.
- A record's path is `records/**/<slug>--<ulid>.md`, or `records/**/<ulid>.md` for a type that `store.yaml` declares without a slug. The folders under `records/` are free, for the store's own organization: A store can group its records by type, by year, or by the account to which they belong.
- The path never identifies a record or states its type; the `id` and the `record-type` field do. The ULID in the filename duplicates the `id` so that a person or `grep` can find a record without parsing every file, and `check` reports a filename whose ULID differs from its `id`.
- Under `records/`, every file is a record or matches a `sidecars` pattern in `store.yaml`, whatever its extension. `check` reports any other file, so that a record with a mistyped name, or a file in an unexpected place, is not skipped silently. In the working tree, `check` skips a file that git ignores and a file or a folder whose name starts with a dot, such as `.DS_Store`; it reports one that is in the index or in a commit.
- A slug consists of lowercase ASCII letters and digits in groups joined by single hyphens, such as `2026-03-14-annual-filing`. It never contains `--`, which separates it from the ULID, and it is at most 60 characters long.
- `create` derives the slug from the title unless the caller names one: It decomposes the title (Unicode NFKD), removes the combining marks, lowercases the result, replaces each run of other characters with one hyphen, trims the hyphens at both ends, and cuts the result at the last hyphen within 60 characters. A migration uses the same rule.
- The slug is a label that is fixed when the record is created. A slug that differs from the title is not a finding. `check` warns when two records of one type and kind in a store have the same slug, because a bare slug that matches both cannot be resolved.

### `store.yaml`

```yaml
spec-version: 1
id: example-records
title: Example Co. records
scope: The company's parties, events, and documents.
visibility: private
sidecars:
  - accounts/*/todo.md
record-types:
  entity:
    kinds:
      person:
        schema: schemas/person.schema.json
        directory: people
      account:
        schema: schemas/account.schema.json
  event:
    schema: schemas/event.overlay.schema.json
  document: {}
  assertion: {}
  observation:
    schema: schemas/observation.schema.json
    has-slug: false
```

| Field          | Type            | Required | Meaning                                                                                              |
| -------------- | --------------- | -------- | ---------------------------------------------------------------------------------------------------- |
| `spec-version` | integer         | yes      | The version of this format to which the store conforms                                               |
| `id`           | string          | yes      | The store's name, unique among the stores that a caller opens together                               |
| `title`        | string          | yes      | A human-readable name                                                                                |
| `scope`        | string          | yes      | What belongs in the store, in one sentence                                                           |
| `visibility`   | string          | yes      | `private`, `shared`, or `public`: how widely the store is shared                                     |
| `sidecars`     | list of strings | no       | Glob patterns, relative to `records/`, of the files that are not records. A pattern may contain `**` |
| `record-types` | map             | yes      | Each record type that the store uses, with the settings below                                        |

Each entry of `record-types` takes these settings, all optional for a core type:

| Setting     | Type    | Meaning                                                                                                                                                                                                                                                                            |
| ----------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schema`    | path    | A JSON Schema, relative to the store root. For a store-local type, it is required and defines the type. For a core type, it is an overlay that constrains the type, as "Schemas" states                                                                                            |
| `directory` | path    | The folder under `records/` into which `create` writes a record of the type when the caller does not name one. Default: the type's name                                                                                                                                            |
| `kinds`     | map     | The kinds of the type that the store declares, each with an optional `schema`, `directory`, and `verbatim` of its own, which take the place of the type's `directory` and `verbatim` and add to its `schema`. When a type declares `kinds`, a record of any other kind is an error |
| `has-slug`  | boolean | Whether a record of the type has a slug in its filename. Default: `true`. With `false`, the file is `<ulid>.md` and a reference to it is the bare ULID, which suits a log of records that other records rarely reference                                                           |
| `verbatim`  | boolean | Whether a record's body is stored as received, such as an email whose bytes a digest covers. Default: `false`. With `true`, memex writes the body without adding a trailing newline, and does not read any body link in it, as "Body links" states                                 |

`store.yaml` is closed: `check` reports a key that the format does not define, which catches a mistyped one. The configuration of a tool that works on the store stays in files of the tool's own.

### Record file

A record is one Markdown file: YAML frontmatter for the structured fields, then an optional prose body.

```markdown
---
id: 01JF8Z9K2P4R6S8T0V2X4Z6B8D
record-type: event
kind: annual-filing
title: Annual report filed for 2026
created-at: 2026-12-28T15:04:06Z
date: 2026-03-14
participants:
  - entity: example-co--01JF8ZA3H5K7M9P1R3T5V7X9Z1
    role: filer
  - entity: jane-doe--01JF8Z6Q4M9W1T3Y5B7C2D0E8G
sources:
  - filing-receipt--01JF8ZB7N9Q1S3V5W7Y9A1C3E5
external-refs:
  - system: registry
    ref: AR-2026-004417
---

Filed online. Confirmation number in the attached receipt.
```

### Common fields

Every record may contain these, whatever its type.

| Field           | Type                                  | Required | Meaning                                                   |
| --------------- | ------------------------------------- | -------- | --------------------------------------------------------- |
| `id`            | ULID                                  | yes      | The record's identity, permanent across moves and renames |
| `record-type`   | string                                | yes      | One of the types that `store.yaml` declares               |
| `title`         | string                                | yes      | A one-line description                                    |
| `created-at`    | UTC timestamp or calendar date        | yes      | When the record was written                               |
| `tags`          | list of strings                       | no       | Free-form tags                                            |
| `supersedes`    | reference                             | no       | The record that this one replaces                         |
| `sources`       | list of sources                       | no       | The evidence for what the record states                   |
| `external-refs` | list of `{system, kind?, ref?, url?}` | no       | The same thing as another system holds it                 |

- A source is either a reference to a record, normally a `document`, or `{kind?, ref?, url?}` with at least one member, which names material outside every store, such as a web page, an email thread, or a chat message.
- An external ref states correspondence, not evidence: the entry in the books for a payment, the ticket that tracks an event, or the wiki page that describes an entity. It needs a `ref` or a `url`. Its `kind` states what the item is to the record, which tells apart several items of one system, such as three wiki pages with different purposes.
- `created-at` is the authority for when a record was written. The timestamp inside the ULID is when the id was minted, which differs for an imported record, and memex never reads it as data.
- The format does not have an `updated` field. Git records each change to a record's file, which is not the same fact as the last change to what the record states: A move, a formatter run, and a migration also change the file. A store whose tooling maintains the second fact adds a field for it, such as `updated-at`, through its overlay.

Field names are kebab-case. `kind` is the subtype within a record type; the format does not use any field named `type`, and a store may add one. A store may add fields to any type: The core schemas allow additional properties, and a store's overlay can declare and close them.

### References

A reference is the target's filename stem, in a frontmatter field or in a body link, as "Body links" states. The stem is `<slug>--<ulid>`, or the bare `<ulid>` for a record of a type without a slug.

- The ULID alone identifies the target. The slug is a label, which lets a person review a reference in a diff and lets `check` catch a reference whose ULID was copied from the wrong record.
- `check` warns when a reference's slug differs from the slug of the target's filename, or when a reference to a record that has a slug is a bare ULID. `memex store fix` rewrites both. The finding is a warning, not an error, because renaming a record in one store cannot rewrite the references to it in another.
- A reference may point into another store: The library resolves it across the stores that the caller opens. Finding those stores, for example through a registry, is the caller's job, not the format's.
- A reference never points from a store into a less widely shared one, such as from a `public` store into a `private` one, because the reference would reveal the target's id and slug. `check` reports such a reference.
- A writer may state a frontmatter reference as a bare slug, such as `entity: jane-doe`. The bare slug is an input form only: `create`, `memex record create`, and `memex store fix` resolve it with one function and write `<slug>--<ulid>`, and `check` reports a bare slug as an error, so a committed reference always contains the ULID.
- The resolver searches the referring record's own store, among the records of the type and kind that the field's `x-memex-ref` names. When several records match, it searches outward from the referring record's folder and takes the match in the nearest folder that contains one anywhere beneath it: An event in `accounts/a/events/` finds a use case in `accounts/a/use-cases/` through `accounts/a/`. When that folder contains several, it fails and lists them. It never guesses.

A schema declares that a field is a reference, and what its target must be, with the `x-memex-ref` keyword:

```json
{
  "properties": {
    "owner": {
      "type": "string",
      "x-memex-ref": { "record-type": "entity", "kind": "person" }
    }
  }
}
```

Both members of `x-memex-ref` are optional. The core schemas annotate their own reference fields in the same way. `check` reports a reference whose target has another type or kind, and `referrers()` reads the annotated fields and the body links. A rule that relates two records beyond the target's type and kind, such as "a use case of the same account", is a store check rather than a schema rule.

In a field that takes a reference or another value, such as `sources`, a string in the form of a reference is one, and the schema puts `x-memex-ref` on that branch of its `oneOf`.

A relation is stored on one side only, and the library derives the other: `supersedes` is stored on the newer record, and the older record's successor is computed. The same holds for an entity's `relations`.

### Body links

A body link is `[[<target>]]`, `[[<target>|<label>]]`, `[[<target>#<heading>]]`, or `[[<target>#<heading>|<label>]]`, where `<target>` is a reference.

- The parser skips fenced code and code spans, so a shell test such as `[[ -z "$x" ]]` in an example is not a link.
- Any other text in double brackets that is not a reference, such as a link by title, is an `unresolved-reference` error, so that a link in another tool's form does not pass silently.
- `check` resolves the target record of a heading link and does not verify the heading.
- An embed, `![[<target>]]`, is a body link when its target is a reference. memex does not read any other embed, such as the name of an image.
- In a table cell, where a bare `|` ends the cell, the label separator is written `\|`, as in `[[<target>\|<label>]]`, and memex reads it as `|`.
- A label is free text, and `check` does not compare it with anything. `memex store fix` writes the target's `title` as the label of a link that lacks one, with `\|` as the separator on a row of a table, and it leaves an existing label and its separator unchanged.
- A body link contains the slug as well as the ULID, although the label already serves the reader, because a note tool resolves a link by the name of the target's file.
- memex does not read any body link in the body of a record whose type or kind `store.yaml` declares `verbatim`: `check` and `create` do not report text in double brackets there, `memex store fix` does not rewrite it, and `links()` and `referrers()` do not count it. The record's frontmatter references are read and checked as in any other record.

### Dates

- `created-at` and `verified-at` are UTC timestamps, `YYYY-MM-DDTHH:MM:SSZ`, because they record when something was done to a file. `closed-at` of a task is one too, because it records when the task closed. Each also accepts a calendar date, for a record whose time of day is not known: A converter does not invent one.
- `date` and `end` of an event, `due-at` of a task, `date` of a document, and `from` and `to` of a relation each accept a UTC timestamp, a calendar date, `YYYY-MM-DD`, a month, `YYYY-MM`, or a year, `YYYY`, so that a record states what its source states: the moment of a meeting or an email, the day of a filing, or only the month or the year. A converter neither invents a precision that its source lacks nor discards one that its source has.
- memex reads every date in UTC. A calendar date, a month, or a year stands for its whole span in UTC, so `2026-03-14` covers the moments from `2026-03-14T00:00:00Z` up to `2026-03-15T00:00:00Z`, and an `end`, a `due-at`, or a `to` of `2026-03` includes March. A span sorts by its start.

## Core record types

### `entity`

A person or an organization.

| Field         | Type                                 | Required | Meaning                                                                                                               |
| ------------- | ------------------------------------ | -------- | --------------------------------------------------------------------------------------------------------------------- |
| `kind`        | string                               | yes      | `person`, `company`, `government`, or another kind that the store uses                                                |
| `identifiers` | list of `{scheme, value}`            | no       | The values by which a scheme identifies the entity, such as a registration number, an email domain, or a chat channel |
| `contacts`    | list of `{kind, value}`              | no       | Email addresses, phone numbers, postal addresses, and websites                                                        |
| `relations`   | list of `{kind, entity, from?, to?}` | no       | This entity's relations to others, such as `employee-of`, `director-of`, or `accountant-for`                          |

`findByIdentifier` returns every entity with a given identifier among the opened stores. `check` warns about an identifier that two entities of one store share. It does not compare stores, because the result would then depend on which stores are open. A name is not an identifier, because a scheme does not issue it: A store matches names in its own code. `findByContact` returns every entity with a contact of a given kind and value, and `check` does not warn about a contact that two entities share, because people of one company can share an office phone or an inbox. A ticket is an external ref, and `findByExternalRef` finds the records of any type that have one, narrowed by the ref's `kind` when the caller gives one: A Gmail thread and its first message share a `ref` and differ in `kind`. Every lookup compares values exactly, because contact kinds and identifier schemes belong to the store, and the format does not define when two values of one are equal: A caller normalizes a value, such as by lowercasing an email address, before it looks the value up.

### `event`

Something that happens at a time or on a date, whether it has happened yet or not.

| Field          | Type                      | Required | Meaning                                                               |
| -------------- | ------------------------- | -------- | --------------------------------------------------------------------- |
| `kind`         | string                    | yes      | What happens, such as `meeting`, `tax-filing`, or `dividend`          |
| `date`         | date                      | yes      | When it happens or begins                                             |
| `end`          | date                      | no       | When it ends                                                          |
| `participants` | list of `{entity, role?}` | no       | The entities involved, each with the part that it played in the event |

The documents that record or prove an event are its `sources`, and its entry in the books is one of its `external-refs`.

### `task`

Something to be done, when it is due if a date applies, its state, and what settled it.

| Field          | Type                           | Required | Meaning                                                                    |
| -------------- | ------------------------------ | -------- | -------------------------------------------------------------------------- |
| `kind`         | string                         | yes      | What is to be done, such as `tax-filing`, `payment`, or `customer-request` |
| `status`       | string                         | yes      | `open`, `done`, or `cancelled`                                             |
| `progress`     | string                         | no       | `in-progress`, `waiting`, or `paused`; absent means not started            |
| `due-at`       | date                           | no       | When it is due. A day, a month, or a year includes its whole span          |
| `closed-at`    | UTC timestamp or calendar date | no       | When the task stopped being `open`                                         |
| `closed-by`    | list of references             | no       | The records that settled it, normally events or documents                  |
| `participants` | list of `{entity, role?}`      | no       | The entities involved, such as the owner and the requester, as on `event`  |

- `done` means that the intended outcome was reached or the decision was made, including a decision against. `cancelled` means closed without being done, for any reason: withdrawn, waived, failed, or no longer relevant. A partly done task closes as `done`, with a new task for the remainder.
- `in-progress` means that the owner is working on it; `waiting`, that the next step belongs to someone or something else; `paused`, that the owner set aside work that had started. A task postponed before it starts has no `progress`.
- `closed-by` is required when `status` is `done`. On a `cancelled` task, it names what ended the task, such as a waiver or a withdrawal, when a record of it exists.
- `progress` is allowed only while `status` is `open`, and `closed-at` and `closed-by` only once it is not.
- `status` is the state of the task, not of the record, and it is stored rather than derived: Whether a task was done is a judgment that its dates do not settle, because a filing can arrive on time and be rejected.
- Overdue, an `open` task whose `due-at` has passed, and late, a `closed-at` after the `due-at`, are derived by a reader and never stored. `check` never compares a date with the current time, so that its result does not depend on when it runs.
- What imposes the task, such as a law, a contract, or a request, is among its `sources`.
- A recurring task is one record per occurrence.

### `document`

A file, such as a contract, an email, a filed return, or a resolution.

| Field  | Type   | Required | Meaning                                                    |
| ------ | ------ | -------- | ---------------------------------------------------------- |
| `kind` | string | yes      | Such as `contract`, `email`, `tax-return`, or `resolution` |
| `file` | path   | no       | The attachment, relative to the store root, under `files/` |
| `date` | date   | no       | The document's date: signed, issued, sent, or filed        |

A document without a `file` records a document held elsewhere, such as a paper original. Verbatim evidence, such as a transcript, is a document of a kind that the store names, and other records cite it through `sources`.

### `assertion`

A piece of knowledge.

| Field         | Type                           | Required | Meaning                                                 |
| ------------- | ------------------------------ | -------- | ------------------------------------------------------- |
| `applies-to`  | list of strings                | no       | The contexts in which the assertion holds               |
| `verified-at` | UTC timestamp or calendar date | no       | When the assertion was last checked against its sources |

### Store-local types

A store declares a further type in `store.yaml` with a JSON Schema of its own. Agent knowledge stores, for example, declare `observation` for the episodic notes that agents capture.

## Schemas

Each core type has a JSON Schema (2020-12) that validates its frontmatter, composed with the schema of the common fields. The package ships them, versioned by `spec-version`, so any JSON Schema validator can check a store, and `memex store check` refuses a store whose `spec-version` the installed package does not support.

A store constrains a core type with an overlay, the `schema` of the type's entry in `store.yaml`. memex validates a record against the common schema, the core type's schema, and the overlay together, as one `allOf`. An overlay can do what the open core schemas do not:

- declare the fields that the store adds, with their types and their `x-memex-ref` annotations;
- restrict a core field, such as `kind` to an enumeration;
- reject every undeclared field with `unevaluatedProperties: false`, which catches a misspelled field name. `additionalProperties: false` does not work for that purpose, because it does not see the properties that the other schemas of the `allOf` declare;
- vary the rules by `kind`. A kind with fields of its own takes a schema of its own, under the type's `kinds` in `store.yaml`, which memex composes after the type's overlay. That form suits a type whose kinds share few fields, such as a person and an account, and an app renders it more reliably than an `if` and `then`.

The schemas also describe each field for a person, because a web app renders a record's view and its form from them. Each property of a core schema has a `title` and a `description`, uses a standard `format` where one exists (`date`, `date-time`, `uri`), and keeps its `x-memex-ref`, from which an app builds a link or a record picker. JSON Schema does not order an object's properties, so a schema states the display order of its fields with the `x-memex-order` keyword, a list of field names. Without the keyword, an app shows the common fields, then the core type's, then the store's, each group in the order of its schema file. An overlay should follow the same conventions.

The shipped schemas are under `schemas/v1/` in the package, exported as `@williamthorsen/memex/schemas/v1/<name>.schema.json` for `common`, `store`, and each core type. Each one's `$id` is its URL in the repository, `https://raw.githubusercontent.com/williamthorsen/workshop/main/packages/memex/schemas/v1/<name>.schema.json`, and memex registers the shipped schemas by that `$id`, so it never fetches one. memex embeds the schemas in its code rather than reading the files at run time, so a consumer bundled into a single file still validates records; the files ship for consumers that read them. An overlay refers to a core schema by its `$id`; an overlay without an `$id` is registered under a name of memex's own.

A schema that several stores share, such as the `observation` type of the agent knowledge stores, is copied into each store, so that a store describes itself to any reader, a hosted app included. The copy keeps the `$id` and the version of its origin, and the tooling that owns the schema reports a copy that differs from it.

## Rules

- **Each fact is stored once.** A value that can be derived from other records, such as a balance, a register, or the inverse of a relation, is not stored.
- **Identity is the ULID.** A record can move between folders or stores without breaking any reference to it.
- **Records are edited in place.** Git keeps the history. The format never forbids an edit: A defect in a record is corrected in that record. A record that replaces another, rather than correcting it, is a new record that `supersedes` the old one.
- **The books stay authoritative for money.** An `external-refs` entry points to them.
- **Sensitive personal data stays out.** It belongs in a secret store, referenced in prose if at all.

## Library API

```typescript
/** Opens the given stores together, so that references resolve across them. */
function openStores(sources: StoreSource[]): Promise<StoreSet>;

/** A store's directory, which opens writable, or a `FileSource`, which opens read-only. */
type StoreSource = string | FileSource;

/** Returns the nearest directory, from `start` upward, that contains a store's `store.yaml`, or `undefined`. */
function findStoreRoot(start: string): string | undefined;

/**
 * Creates a record in the store at the given directory without opening the store. It reads `store.yaml`, the schemas,
 * the file listing, and only the records that the new record references.
 */
function createRecord(root: string, input: NewRecord): Promise<WriteResult>;

/**
 * Returns a copy of a record's frontmatter in which each bare slug of a reference is written as `<slug>--<ulid>`, with
 * an `unresolved-slug` finding for each one that does not resolve to exactly one record.
 */
function resolveBareSlugs(
  store: Store,
  recordPath: string,
  fields: Record<string, unknown>,
): Promise<{ fields: Record<string, unknown>; findings: Finding[] }>;

/** Derives a slug from a title by the format's rule, or returns an empty string when the title does not yield one. */
function deriveSlug(title: string): string;

/** Reads a store's files from the git index of the repository at the given root. */
function readGitIndex(root: string): FileSource;

/** Reads a store's files from a commit of the repository at the given root. */
function readGitTree(root: string, rev: string): FileSource;

/** Mints a ULID, by default for the current time. */
function mintId(at?: Date): string;

/** Supplies a store's files, which lets a caller validate something other than the working tree and lets a test pass a fake. */
interface FileSource {
  readonly root: string;
  listFiles(): Promise<string[]>;
  readFile(path: string): Promise<string>;
  /** Reads a file that is not text, such as an attachment under `files/`. */
  readBytes(path: string): Promise<Uint8Array>;
}

interface StoreSet {
  readonly stores: Store[];
  get(id: string): MemexRecord | undefined;
  list(query?: RecordQuery): MemexRecord[];
  /** Returns the records that reference the given one, which is how inverse relations are derived. */
  referrers(id: string): MemexRecord[];
  /** Returns the frontmatter references and the body links of the given record. */
  links(id: string): RecordLink[];
  findByContact(kind: string, value: string): MemexRecord[];
  findByExternalRef(system: string, ref: string, kind?: string): MemexRecord[];
  findByIdentifier(scheme: string, value: string): MemexRecord[];
  /** Returns the open tasks, ordered by when they are due, each marked overdue as of `at`, by default now. */
  openTasks(at?: Date): OpenTask[];
  /** Reads the stores again and returns a new snapshot. */
  refresh(): Promise<StoreSet>;
  validate(options?: ValidateOptions): Promise<Finding[]>;
}

interface Store {
  readonly root: string;
  readonly manifest: StoreManifest;
  /** The store's files, through which a store check or an app reads a sidecar file or an attachment. */
  readonly files: FileSource;
  /** Returns the common schema, the type's schema, the store's overlay, and the kind's schema, composed. */
  schemaFor(recordType: string, kind?: string): JsonSchema;
  list(query?: RecordQuery): MemexRecord[];
  get(id: string): MemexRecord | undefined;
  create(input: NewRecord): Promise<WriteResult>;
  update(id: string, changes: RecordChanges, options?: UpdateOptions): Promise<WriteResult>;
  supersede(id: string, input: NewRecord): Promise<WriteResult>;
  validate(options?: ValidateOptions): Promise<Finding[]>;
}

interface MemexRecord<TFields = Record<string, unknown>> {
  readonly id: string;
  /** The whole frontmatter as written, with the field names of the file. */
  readonly fields: Readonly<TFields>;
  readonly body: string;
  readonly path: string;
  readonly storeId: string;
  /** A hash of the file's content, which changes with every edit. */
  readonly version: string;
}

/** An open task as `openTasks` lists it, with whether its due date has passed. */
interface OpenTask {
  record: MemexRecord;
  overdue: boolean;
}

interface RecordLink {
  /** The frontmatter field that contains the reference; absent for a link in the body. */
  field?: string;
  targetId: string;
  label?: string;
}

type WriteResult = { ok: true; record: MemexRecord; warnings: Finding[] } | { ok: false; findings: Finding[] };

/** The changes that `update` makes: Each named field is set, or removed when its value is `undefined`. */
interface RecordChanges {
  fields?: Record<string, unknown>;
  /** The new body. When it is absent, the body is kept byte for byte. */
  body?: string;
}

interface UpdateOptions {
  /** The `version` that the editor read. The update fails with a `conflict` finding when the file has changed since. */
  ifVersion?: string;
}

interface NewRecord {
  /** The frontmatter. `create` mints `id` and sets `created-at` when the input lacks them; an import supplies both. */
  fields: Record<string, unknown>;
  body?: string;
  /** The folder under `records/`, by default the `directory` of the record's kind or type. */
  directory?: string;
  /** The filename's slug, by default derived from the title. */
  slug?: string;
}

interface RecordQuery {
  recordType?: string;
  kind?: string;
  tags?: string[];
}

interface ValidateOptions {
  /** The store's own checks, which run after the core checks. */
  checks?: StoreCheck[];
}

/** Reports findings on the opened stores under codes of its own. It reads other files through each store's `files`. */
type StoreCheck = (stores: StoreSet) => Finding[] | Promise<Finding[]>;

/** A store's `store.yaml`, with the field names of the file. */
interface StoreManifest {
  readonly 'spec-version': number;
  readonly id: string;
  readonly title: string;
  readonly scope: string;
  readonly visibility: StoreVisibility;
  readonly sidecars?: readonly string[];
  readonly 'record-types': Readonly<Record<string, RecordTypeSettings>>;
}

type StoreVisibility = 'private' | 'shared' | 'public';

interface RecordTypeSettings {
  readonly schema?: string;
  readonly directory?: string;
  readonly kinds?: Readonly<Record<string, KindSettings>>;
  readonly 'has-slug'?: boolean;
}

interface KindSettings {
  readonly schema?: string;
  readonly directory?: string;
}

/** A JSON Schema, as a plain object. */
type JsonSchema = Record<string, unknown>;

interface Finding {
  code: string;
  severity: 'error' | 'warning';
  path: string;
  /** The id of the store whose file the finding concerns; validation sets it, and a failed write omits it. */
  storeId?: string;
  recordId?: string;
  field?: string;
  message: string;
}
```

- `create` and `supersede` mint the id and set `created-at` unless the input supplies them, resolve each bare slug, validate the record, and write the file into the record's directory. A write that fails validation returns its findings, each with the `field` that it concerns, and does not write anything. A failure of another kind, such as an unwritable directory, throws.
- `createRecord` reads `store.yaml`, the schemas, the file listing, and the records that the new record references. It does not parse the rest of the store, so an append to a store of thousands of records stays cheap. It checks the new id against the listing, and leaves `duplicate-slug` and `duplicate-identifier`, which need the whole store, to `validate`. A reference that is not in the store is a warning rather than an error, because the other stores are not open. `Store.create` does the same work over the snapshot that it already holds, and resolves references across its set.
- A bare slug resolves among the referring record's own store, to the records of the type and kind that the field requires, outward from the referring record's folder to the nearest folder that contains a match. When that folder contains several, the resolver reports them and does not choose.
- `update` changes only the fields that the caller names. It never renames the file, and it leaves the order of the other fields and the comments in the frontmatter as they were, so that an edit shows a diff of what changed. `memex store fix` rewrites references under the same rule.
- `update` reads the file again at write time, so `ifVersion` is compared with the file as it is. Changing `id` or `record-type` fails with a `schema` finding. A write never replaces an existing file except through `update`.
- A store opened from a directory is writable. A store opened from a `FileSource` is read-only, and its write methods throw.
- The library writes the working tree and never stages or commits. The caller commits.
- A `StoreSet` is a snapshot of the files at the time of opening: `get` and `list` are synchronous, and they do not see a later change until `refresh`.
- A `MemexRecord`, a `RecordLink`, and a `Finding` are plain data that serialize to JSON without loss, so an app can send them to a browser.
- Parsing, validation, and resolution read files only through a `FileSource`, so they work over any source that a caller supplies.
- A store check that compares two revisions, such as one that forbids a change to a committed record, opens the other revision itself with `readGitTree`.
- The package exports a typed interface for each core type's fields, generated from the schemas, for use as `TFields`: `EntityFields`, `EventFields`, `DocumentFields`, `AssertionFields`, and `TaskFields`. The interfaces keep the kebab-case names of the file, so a field has one name in the file, in the schema, and in code.
- `list` does not take a predicate: A caller filters the array that it returns.
- `openTasks` returns the tasks whose `status` is `open`, whatever their `progress`. A task is overdue once its `due-at` has passed, read as "Dates" states: a timestamp at that moment, and a date, a month, or a year once its whole span has passed. The tasks are ordered by the start of their `due-at`, then by its end, so that `2026-03-01` precedes `2026-03`, then by path. A task without a `due-at`, or with one that does not parse, comes last and is never overdue.
- The core finding codes are `schema`, `unresolved-reference`, `unresolved-slug`, `reference-type-mismatch`, `stale-reference-label`, `reference-to-less-shared-store`, `missing-file`, `duplicate-id`, `duplicate-identifier`, `duplicate-slug`, `id-filename-mismatch`, `not-a-record`, `conflict`, `unknown-record-type`, `unknown-kind`, and `unsupported-spec-version`. A store check names its codes `<store-id>/<name>`, which keeps them apart from the core codes and from another store's.

## CLI

- `memex store init [<path>]` creates a store by writing its `store.yaml`, as "`store.yaml`" defines it, in the directory, by default the working directory, and prints the file's path. `--title` and `--scope` are required; `id` defaults to the directory's name, `visibility` to `private`, `spec-version` to the one that the package supports, and `record-types` to the five core types, and `--id`, `--visibility`, and `--types`, a comma-separated list, override them. The manifest is validated as `memex store check` validates it and is not written when a finding is an error: The command prints the findings on stderr and exits 1. A directory that does not exist or already contains `store.yaml` is a usage error, as is a directory whose name is not a valid id when `--id` is not given. It writes nothing else: It does not run `git init`, create folders, or register the store, because finding stores is the caller's job, as "References" states.
- `memex store check [<path>...]` validates the stores at the paths together, by default the store that contains the working directory, prints each finding, and exits 1 when one is an error. `--staged` validates the git index rather than the working tree, which is what a pre-commit hook needs, and `--tree <rev>` validates a commit.
- `memex record create <record-type>` creates a record through `createRecord` in the store that contains the working directory, and prints its path. The record type must be one that the store declares. `--from <file>` reads the record's fields and body from a Markdown file with frontmatter, and `--from -` from stdin, so that an agent writes a complete record with one command. `--title` and `--kind` set those fields, overriding the input's; `--dir <path>` names the record's folder under `records/`, and `--slug <slug>` its slug. A record that fails validation is not written: The command prints the findings on stderr and exits 1.
- `memex record view <id>` prints a record of the store that contains the working directory: its file exactly as stored, or under `--json` its `MemexRecord`, with `path` relative to the working directory. `<id>` is the record's ULID or its stem, `<slug>--<ulid>`, whose slug is ignored; a bare slug is a usage error, because several records may share it. An id that the store does not contain fails the run with a message on stderr and nothing on stdout.
- `memex record list` prints the records of the store that contains the working directory, narrowed by `--record-type`, `--kind`, and `--tag`, which repeats; a record matches when it has every tag given.
- `memex record referrers <id>` prints the records that reference the given one, which `<id>` names as `memex record view` takes it. An id that the store does not contain fails the run, so that a mistyped id does not read as a record without referrers.
- `memex record find` prints the entities with an identifier, given `--scheme <scheme> --value <value>`; the entities with a contact, given `--contact <kind> --value <value>`; or the records with an external ref, given `--system <system> --ref <ref>`, which `--ref-kind <kind>` narrows to the refs of that kind. Exactly one complete lookup is a valid invocation, and anything else is a usage error.
- `record list`, `record referrers`, and `record find` print one line per record, ordered by path: its file, relative to the working directory, a tab, and its title. Under `--json`, they print `{"records": [...]}`, each record with its `id`, `path`, `storeId`, and `fields` but without its body, which `record view` prints. An empty result prints nothing and succeeds.
- `memex task list` prints the open tasks of the store that contains the working directory, as `openTasks` lists them at the current time: one line per task with its `due-at` as stored, `overdue` or nothing, its file relative to the working directory, and its title, separated by tabs. Under `--json`, it prints `{"tasks": [...]}`, each with the fields that `record list` prints and `overdue`. An empty result prints nothing, or `{"tasks": []}` under `--json`, and succeeds.
- `memex store fix [<path>]` repairs the references of the records at or under `<path>`, a record file or a folder, by default every record of the store that contains the working directory. It resolves each frontmatter bare slug as `create` does, rewrites each reference and body link whose slug differs from the target's filename or that is a bare ULID of a record with a slug, and writes the target's `title` as the label of each body link that lacks one, except an embed's. It opens only the store that contains the path, so a target in another store is left as it is. It replaces the text of each repaired value and link in the file, so every other byte stays as it was, and it does not write a record to which the repair would add an error, by code and field, or whose file changed after `store fix` read it, which it reports as a `conflict`. It reports a link whose target's title contains a bracket or a line break, or a `|` on a row of a table, which would break the link or the cell as a label, as `label-not-written`, and a value that is not a plain or quoted scalar of the file, such as one reached through a YAML alias, as `edit-not-in-place`; both are warnings, and neither is a core finding code. It prints each repair on stdout, and `--json` prints `{"repairs": [...], "findings": [...], "written": <boolean>}`. `-n` or `--dry-run` reports the same repairs and writes nothing. The run fails when a bare slug does not resolve to one record or a record is not written.

Every command offers `--json`. An agent in a store without a `package.json` reads and writes the store through these commands alone.

## Web app

A web app that renders any store from its schemas is a planned consumer, and the library and the schemas are written to support it.

- **Local, read and write.** The primary use: The app runs beside a clone of the store, opens the directory, and both reads and writes records. An agent may write the same working tree, so the app passes `ifVersion` to `update` and calls `refresh` after a change.
- **Hosted, read-only.** The app opens a `FileSource` that it supplies, such as one over a hosting service's API, or `readGitTree` over a clone on its server.

The app relies on these parts of the design: `schemaFor` and the schemas' descriptions of each field, for views and forms; `x-memex-ref`, `links`, and `referrers`, for links between records in both directions; findings from a failed write, for the messages beside a form's inputs; plain-data records, for the browser; and `files`, for sidecar files and attachments.

Each of these can be added later without changing an existing method or a record already written: the time of a record's last change and its history, both derived from git; a listing of the sidecar files beside a record; and full-text search. A method that derives a time from git must state which commits it counts, because a move and a migration also change a file, and a hosted `FileSource` may not have git behind it.

## Decisions

| Decision                                                                 | Reason                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Markdown with YAML frontmatter                                           | The common format of note tools and static-site generators: readable, diffable, reviewable, and easy for an agent to write                                                                                                                                                                                      |
| JSON Schema 2020-12                                                      | The standard schema language for YAML and JSON, which editors and validators already understand                                                                                                                                                                                                                 |
| `created-at` and `verified-at`, not `created` and `last-verified`        | A name that ends in `-at` states that the value is a time; `created` alone reads as a boolean                                                                                                                                                                                                                   |
| ULIDs as identity                                                        | Globally unique without coordination, sortable by time, and independent of the path                                                                                                                                                                                                                             |
| `record-type`, not `type`                                                | `type` is overloaded; the prefix keeps it unambiguous, and kebab-case matches every other field                                                                                                                                                                                                                 |
| Five core types                                                          | People and organizations, dated events, things to be done, documents, and knowledge cover both kinds of store; everything else is a `kind` or a store-local type                                                                                                                                                |
| `task` as a core type, with `due-at` optional, not `deadline`            | The record models something to be done, and a due date is one property of it; a type that requires the date leaves a thing to be done without one, such as a request, without a core type                                                                                                                       |
| `task` as a core type, not an `event` kind                               | Kinds belong to stores, so the core cannot define fields for one kind, and an event is something that happens, which an unfinished task has not                                                                                                                                                                 |
| Three statuses, `open`, `done`, and `cancelled`                          | They are the outcomes that dates cannot settle. Overdue is `open` with a past `due-at`, and late is `closed-at` after `due-at`, so neither is stored. A store that must tell a waiver from a lapse adds a field through its overlay                                                                             |
| `progress` separate from `status`, allowed only while `open`             | One field then never states two things, and a record cannot be both done and waiting                                                                                                                                                                                                                            |
| `in-progress`, `waiting`, and `paused`, without `blocked` or `in-review` | Each answers whose move it is. Blocked by another task is better stored as a reference, which a later `blocked-by` field can add without changing existing records, and a stored value would go stale when the blocker closes. In-review is a case of `waiting`                                                 |
| A fixed set of values, not statuses that a store maps to categories      | A record then states by itself whether it is open, and the rules stay in the JSON Schema, where any validator and an app can apply them                                                                                                                                                                         |
| `closed-at` stored                                                       | When a task closed is a fact about the task, which git's history of the file does not state dependably, and "late" cannot be derived without it                                                                                                                                                                 |
| `closed-by` on the task                                                  | The status and its evidence stay in one record, so closing a task is one edit, and a reader sees both without a lookup of referrers; it also names what ended a cancelled task, such as a waiver                                                                                                                |
| `due-at`, not `due`                                                      | `due` alone reads as a boolean, as `created` did                                                                                                                                                                                                                                                                |
| A task's `status` stored, not derived                                    | Whether a task was done is a judgment that its dates do not settle; a stored value also keeps `check` independent of the current time                                                                                                                                                                           |
| Relations stored on one side                                             | Storing both sides states the same fact twice, and the two copies drift                                                                                                                                                                                                                                         |
| Edits in place, with git as history                                      | Immutable records and correction chains cost more than a small store gains from them, and a rule against edits blocks the correction of a plain defect. A store that needs such a rule for a type enforces it with a check of its own                                                                           |
| Free folders under `records/`                                            | A type folder restates `record-type`, and it prevents a store from grouping the records of one account, which is how its agents read them                                                                                                                                                                       |
| References as `<slug>--<ulid>`                                           | A list of bare ULIDs cannot be reviewed in a diff, and a wrong but valid ULID passes every check                                                                                                                                                                                                                |
| The filename is not the title                                            | A link by title breaks on a rename and collides by name, and identity in the filename prevents both. The cost is real: A note tool shows `<slug>--<ulid>` in its file list, its switcher, and its graph, and a person who creates a note by hand needs `memex record create`                                    |
| A type may omit the slug                                                 | In a log of thousands of records that other records rarely reference, a slug is a truncated sentence that does not serve any reader, and `<ulid>.md` sorts by time                                                                                                                                              |
| `verbatim` in `store.yaml`, not a schema annotation                      | It governs how memex reads a record rather than which fields the record has, and a stored external text, such as an email, cannot escape text in double brackets because a digest covers its bytes                                                                                                              |
| A stated slug rule with a length cap                                     | `create`, `memex store fix`, and a migration must derive the same slug, and a title can be longer than a filename may be                                                                                                                                                                                        |
| `x-memex-ref`, not a `format`                                            | Validators treat `format` as a check on one string; an annotation keyword can name the target's type and kind, and other validators ignore it                                                                                                                                                                   |
| Open core schemas, closed by a store's overlay                           | A store knows its own kinds and added fields; the format does not                                                                                                                                                                                                                                               |
| `updated` is not stored                                                  | Git records the last change of a record's file, not of what the record states, so the core can neither derive that fact nor keep a stored copy current under direct edits. A store whose tooling maintains it adds the field through its overlay                                                                |
| `sources` and `external-refs` on every type                              | Any record can rest on evidence and can correspond to an item in another system; a field per system, such as `ledger-ref`, is a domain field                                                                                                                                                                    |
| `participants` with a role, not a flat list                              | A flat list cannot tell the account that an event concerns from a person who attended                                                                                                                                                                                                                           |
| `filed-with`, `diataxis`, and `aliases` left out                         | Each is a field of one domain, which a store adds through its overlay                                                                                                                                                                                                                                           |
| Lookup through `identifiers`, not `aliases`                              | An email domain or a chat channel is an identifier in a scheme. A name is not, and a ticket is an external ref, which has a lookup of its own                                                                                                                                                                   |
| A store declares its `visibility`                                        | A reference from a widely shared store would reveal the id and the slug of a private record                                                                                                                                                                                                                     |
| Field names in code are the file's own                                   | CamelCase common fields beside kebab-case type fields gave one record two conventions                                                                                                                                                                                                                           |
| `list` without `where`                                                   | An equality filter cannot express a range, and a caller filters an array with less machinery than a predicate option would add                                                                                                                                                                                  |
| `memex task list`, not `memex tasks` or `memex record list-tasks`        | A command group for each kind of thing that the CLI works on gives `memex task --help` and a place for each later task command, which a flat verb does not                                                                                                                                                      |
| The groups `store` and `record`, not a group per record type             | A store declares its own record types, so the CLI cannot fix a group for each one, and a group per core type would duplicate `record list --record-type`; a type gets a group of its own, as `task` has, only for behavior specific to it                                                                       |
| The flat names kept as deprecated names for one release, then removed    | A store's README, a document in another repository, or a pre-commit hook names them, and a store without a `package.json` does not pin a memex version; removing them at once would make every consumer change in step with the release; once no consumer named them, they only kept two names for each command |
| Duplicate identifiers compared within one store                          | A comparison across stores would make the result of `check` depend on which stores are open, and two stores that describe one company could not repair the duplicate                                                                                                                                            |
| A bare slug as an input form only                                        | Looking up a ULID for every reference makes an agent's writes heavier; a resolver that fails rather than guesses keeps the stored form exact                                                                                                                                                                    |
| A failed write returns findings                                          | A form marks the input that each finding concerns, which a thrown message does not allow                                                                                                                                                                                                                        |
| A `StoreSet` is a snapshot                                               | Synchronous reads over a fixed state are simple to reason about; `refresh` makes the moment of change explicit                                                                                                                                                                                                  |
| Writable from a directory, read-only from a `FileSource`                 | The local app writes a working tree, and the hosted app only reads                                                                                                                                                                                                                                              |
| The library never commits                                                | Whoever runs the app or the agent decides what a commit contains                                                                                                                                                                                                                                                |
| A schema and a directory per kind                                        | Two kinds of one type, such as a person and an account, may not share any field of their own, and they are kept in different folders                                                                                                                                                                            |
| `x-memex-order` for display order                                        | JSON Schema leaves properties unordered, and an order that rests on a parser's behaviour is not a rule                                                                                                                                                                                                          |
| `update` preserves what it does not change                               | The app and agents write the same working tree, and a write that serializes the whole frontmatter again makes every diff noisy                                                                                                                                                                                  |
| `create` accepts an existing `id` and `created-at`                       | An import keeps the ids that other systems already cite and the times at which the records were written                                                                                                                                                                                                         |
| `create` does not parse the store                                        | A capture command appends many times a day to a store of thousands of records                                                                                                                                                                                                                                   |
| A timestamp field accepts a calendar date                                | Many existing records state only a day, and a time of day added by a converter would be invented                                                                                                                                                                                                                |
| A date field accepts a timestamp, a day, a month, or a year              | A meeting or an email is a moment, a filing is a day, and an old record may state only a month or a year; one form for all of them would invent or discard what a source states                                                                                                                                 |
| Shared schemas are copied into each store                                | A store without a `package.json` cannot resolve a schema from a package, and a hosted app renders a store from the store alone                                                                                                                                                                                  |
| `store.yaml` is closed                                                   | An open file would accept a mistyped key, and a tool's configuration has files of its own                                                                                                                                                                                                                       |
| `check` covers `records/` only                                           | A store's root contains a README and tool configuration, so a rule against undefined entries there would fail on correct stores. A tool that migrates a store adds a store check against its old layout                                                                                                         |

Dropped after review, each because a small store does not need it and because it can be added later without changing records already written: domain payload standards, versioned profiles, content hashes, lifecycle states, valid-time axes, encrypted fields, stored projections, and a JSON-LD context. The lifecycle states are those of a record, such as draft or archived; a task's `status` is the state of the work that the record describes.

## Migration from `kb`

`kb` stores convert through a command in `codeassembly`, and williamthorsen/codeassembly#2458 owns the conversion and the changes to the `kb` tooling. The format supports it in these ways:

- `create` accepts an existing `id` and `created-at`, and `mintId(at)` gives each assertion an id that sorts by its creation time.
- `kb`'s `event` becomes the store-local type `observation`, declared with `has-slug: false`.
- `kb`'s `source` documents, which store emails verbatim with a `digest` of the body, take a kind declared with `verbatim: true`.
- `diataxis`, a required `tags`, and `updated-at` are fields of a store overlay.
- A link by title becomes `[[<slug>--<ulid>|<title>]]`.
- The rules of `kb` that memex does not have, such as the immutability of events, become store checks.

## Open questions

1. **Attachments in git.** Plain git is fine for a few hundred PDFs. Should the format also allow a `file` that points outside the store, such as to cloud storage?
2. **Vendored schemas.** Should a store copy the core schemas into `schemas/`, so that it validates without the package, at the cost of copies to keep current?
