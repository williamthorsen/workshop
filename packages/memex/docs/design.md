# memex: design

Status: draft for review. Comments are welcome on any section; the open questions at the end are the ones on which a decision is still needed.

## Purpose

memex is a standard format for a store of linked records, kept as plain files in a git repository, and a TypeScript library and CLI that read, write, and validate such a store. The name is Vannevar Bush's, from "As We May Think" (1945): "a device in which an individual stores all his books, records, and communications". The links between records play the part of his associative trails.

One format serves two kinds of store:

- **Knowledge stores:** notes of what is known, written by a person or an agent.
- **Records stores:** the people and organizations that one deals with, what happened and when, and the documents that prove it.

Because both kinds share the format, one toolset works across all of them, and a record in one store can link to a record in another.

## Non-goals

- **Not a database.** A store is files that a person can read, diff, and review in a pull request. A query index, if one is ever needed, is derived from the files and disposable.
- **Not a ledger.** Money is kept in the books. A record points to an entry in the books and never replaces it.
- **Not a domain model.** The format defines four general record types. The kinds and fields of a particular domain, such as corporate filings, belong to the stores that use them.
- **Not a secret store.** A record never contains sensitive personal data, such as a government ID number or a birthdate.

## Format

### Store layout

```text
store.yaml
records/
  entity/
    people/
      jane-doe--01JF8Z6Q4M9W1T3Y5B7C2D0E8G.md
  event/
    2026/
      annual-filing--01JF8Z9K2P4R6S8T0V2X4Z6B8D.md
  document/
  assertion/
schemas/            # store-local types, when the store declares any
files/              # attachments, such as signed PDFs
```

- A store is a directory, normally a git repository, that contains only data and configuration. It does not need a `package.json`.
- A record's path is `records/<record-type>/**/<slug>--<ulid>.md`. Subfolders under the record type are free, for the store's own organization.
- The path never identifies a record; the `id` does. The ULID in the filename duplicates the `id` so that a person or `grep` can find a record without parsing every file, and `check` reports a filename whose ULID differs from its `id`.

### `store.yaml`

```yaml
spec-version: 1
id: example-records
title: Example Co. records
scope: The company's parties, events, and documents.
record-types:
  entity: {}
  event: {}
  document: {}
  assertion: {}
  observation:
    schema: schemas/observation.schema.json
```

| Field          | Type    | Required | Meaning                                                                                                                                           |
| -------------- | ------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `spec-version` | integer | yes      | The version of this format to which the store conforms                                                                                            |
| `id`           | string  | yes      | The store's name, unique among the stores that a caller opens together                                                                            |
| `title`        | string  | yes      | A human-readable name                                                                                                                             |
| `scope`        | string  | yes      | What belongs in the store, in one sentence                                                                                                        |
| `record-types` | map     | yes      | Each record type that the store uses. A core type needs no entry beyond its name; a store-local type names its schema, relative to the store root |

### Record file

A record is one Markdown file: YAML frontmatter for the structured fields, then an optional prose body.

```markdown
---
id: 01JF8Z9K2P4R6S8T0V2X4Z6B8D
record-type: event
kind: annual-filing
title: Annual report filed for 2026
created: 2026-12-28T15:04:06Z
updated: 2026-12-28T15:04:06Z
tags: [filings]
date: 2026-03-14
entities: [01JF8Z6Q4M9W1T3Y5B7C2D0E8G, 01JF8ZA3H5K7M9P1R3T5V7X9Z1]
documents: [01JF8ZB7N9Q1S3U5W7Y9A1C3E5]
---

Filed online. Confirmation number in the attached receipt.
```

### Common fields

Every record contains these, whatever its type.

| Field         | Type            | Required | Meaning                                                   |
| ------------- | --------------- | -------- | --------------------------------------------------------- |
| `id`          | ULID            | yes      | The record's identity, permanent across moves and renames |
| `record-type` | string          | yes      | One of the types that `store.yaml` declares               |
| `title`       | string          | yes      | A one-line description                                    |
| `created`     | UTC timestamp   | yes      | When the record was written, `YYYY-MM-DDTHH:MM:SSZ`       |
| `updated`     | UTC timestamp   | yes      | When the record was last changed                          |
| `tags`        | list of strings | yes      | Free-form tags; possibly empty                            |
| `supersedes`  | ULID            | no       | The record that this one replaces                         |

Field names are kebab-case. `kind` is the subtype within a record type; the format does not use any field named `type`. A store may add fields to any type; the core schemas allow additional properties.

### References

A reference is a bare ULID, in a frontmatter field or as `[[<ulid>|<label>]]` in a body. It may point into another store: The ULID alone identifies the target, and the library resolves it across the stores that the caller opens. Finding those stores, for example through a registry, is the caller's job, not the format's.

A relation is stored on one side only, and the library derives the other: `supersedes` is stored on the newer record, and the older record's successor is computed. The same holds for an entity's `relations`.

### Dates

- `created` and `updated` are UTC timestamps, because they record when a file was written.
- `date`, and the `from` and `to` of a relation, are calendar dates, `YYYY-MM-DD`, because a legal or business date is a day in a place, not an instant.

## Core record types

### `entity`

A person or an organization.

| Field         | Type                                 | Required | Meaning                                                                                      |
| ------------- | ------------------------------------ | -------- | -------------------------------------------------------------------------------------------- |
| `kind`        | string                               | yes      | `person`, `company`, `government`, or another kind that the store uses                       |
| `identifiers` | list of `{scheme, value}`            | no       | Official identifiers, such as a registration number, with the scheme that issues them        |
| `contacts`    | list of `{kind, value}`              | no       | Email addresses, phone numbers, postal addresses, and websites                               |
| `relations`   | list of `{kind, entity, from?, to?}` | no       | This entity's relations to others, such as `employee-of`, `director-of`, or `accountant-for` |

### `event`

Something that happened on a date.

| Field        | Type               | Required | Meaning                                                   |
| ------------ | ------------------ | -------- | --------------------------------------------------------- |
| `kind`       | string             | yes      | What happened, such as `tax-filing` or `dividend`         |
| `date`       | calendar date      | yes      | When it happened                                          |
| `entities`   | list of references | no       | The entities involved                                     |
| `documents`  | list of references | no       | The documents that record or prove it                     |
| `ledger-ref` | `{system, ref}`    | no       | The entry in the books, by accounting system and entry id |

### `document`

A file, such as a contract, a filed return, or a resolution.

| Field        | Type          | Required | Meaning                                                    |
| ------------ | ------------- | -------- | ---------------------------------------------------------- |
| `kind`       | string        | yes      | Such as `contract`, `tax-return`, or `resolution`          |
| `file`       | path          | no       | The attachment, relative to the store root, under `files/` |
| `date`       | calendar date | no       | The document's date: signed, issued, or filed              |
| `filed-with` | reference     | no       | The entity with which the document was filed               |

A document without a `file` records a document held elsewhere, such as a paper original.

### `assertion`

A piece of knowledge.

| Field           | Type            | Required | Meaning                                                 |
| --------------- | --------------- | -------- | ------------------------------------------------------- |
| `sources`       | list of strings | no       | URLs or references that support the assertion           |
| `applies-to`    | string          | no       | The context in which the assertion holds                |
| `last-verified` | UTC timestamp   | no       | When the assertion was last checked against its sources |
| `diataxis`      | string          | no       | `tutorial`, `howto`, `reference`, or `explanation`      |

### Store-local types

A store declares a further type in `store.yaml` with a JSON Schema of its own. Agent knowledge stores, for example, declare `observation` for the episodic notes that agents capture.

## Schemas

Each core type has a JSON Schema (2020-12) that validates its frontmatter, composed with the schema of the common fields. The package ships them, versioned by `spec-version`, so any JSON Schema validator can check a store, and `memex check` refuses a store whose `spec-version` the installed package does not support.

## Rules

- **Each fact is stored once.** A value that can be derived from other records, such as a balance, a register, or the inverse of a relation, is not stored.
- **Identity is the ULID.** A record can move between folders or stores without breaking any reference to it.
- **Records are edited in place.** Git keeps the history. A record that replaces another, rather than correcting it, is a new record that `supersedes` the old one.
- **The books stay authoritative for money.** `ledger-ref` points to them.
- **Sensitive personal data stays out.** It belongs in a secret store, referenced in prose if at all.

## Library API

```typescript
/** Opens the stores at the given paths together, so that references resolve across them. */
function openStores(paths: string[]): Promise<StoreSet>;

/** Mints a ULID, by default for the current time. */
function mintId(at?: Date): string;

interface StoreSet {
  readonly stores: Store[];
  get(id: string): MemexRecord | undefined;
  list(query?: RecordQuery): MemexRecord[];
  /** Returns the records that reference the given one, which is how inverse relations are derived. */
  referrers(id: string): MemexRecord[];
  validate(): Finding[];
}

interface Store {
  readonly root: string;
  readonly manifest: StoreManifest;
  list(query?: RecordQuery): MemexRecord[];
  get(id: string): MemexRecord | undefined;
  create(input: NewRecord): Promise<MemexRecord>;
  update(id: string, changes: RecordChanges): Promise<MemexRecord>;
  supersede(id: string, input: NewRecord): Promise<MemexRecord>;
  validate(): Finding[];
}

interface MemexRecord {
  readonly id: string;
  readonly recordType: string;
  readonly title: string;
  readonly created: string;
  readonly updated: string;
  readonly tags: string[];
  readonly supersedes?: string;
  /** The frontmatter as written, including the type's own fields. */
  readonly fields: Readonly<Record<string, unknown>>;
  readonly body: string;
  readonly path: string;
  readonly storeId: string;
}

interface RecordQuery {
  recordType?: string;
  kind?: string;
  tags?: string[];
  /** Field values that a record must equal, by frontmatter field name. */
  where?: Record<string, unknown>;
}

interface Finding {
  code: 'schema' | 'unresolved-reference' | 'missing-file' | 'duplicate-id' | 'id-filename-mismatch' | 'unknown-record-type' | 'unsupported-spec-version';
  severity: 'error' | 'warning';
  path: string;
  recordId?: string;
  field?: string;
  message: string;
}
```

`create` and `supersede` mint the id, set `created` and `updated`, write the file at the path that the format prescribes, and validate the record before writing it. `update` sets `updated`. A write that fails validation throws and writes nothing.

## CLI

- `memex check [<path>]` validates the store at the path, by default the current directory, prints each finding, and exits non-zero when it finds an error.
- `memex new <record-type>` creates a record with a minted id and the common fields, and prints its path.

Both offer `--json`.

## Decisions

| Decision                            | Reason                                                                                                                                        |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Markdown with YAML frontmatter      | The common format of note tools and static-site generators: readable, diffable, reviewable, and easy for an agent to write                    |
| JSON Schema 2020-12                 | The standard schema language for YAML and JSON, which editors and validators already understand                                               |
| ULIDs as identity                   | Globally unique without coordination, sortable by time, and independent of the path                                                           |
| `record-type`, not `type`           | `type` is overloaded; the prefix keeps it unambiguous, and kebab-case matches every other field                                               |
| Four core types                     | People and organizations, dated events, documents, and knowledge cover both kinds of store; everything else is a `kind` or a store-local type |
| Relations stored on one side        | Storing both sides states the same fact twice, and the two copies drift                                                                       |
| Edits in place, with git as history | Immutable records and correction chains cost more than a small store gains from them                                                          |

Dropped after review, each because a small store does not need it and because it can be added later without changing records already written: domain payload standards, versioned profiles, content hashes, lifecycle states, valid-time axes, encrypted fields, stored projections, and a JSON-LD context.

## Migration from `kb`

`kb` stores convert mechanically, through a command in `codeassembly`: `recordType` becomes `record-type`, `kb`'s `event` becomes the store-local `observation`, each assertion gains an `id`, records move from `content/<plural>/` to `records/<record-type>/` with their subfolders, and `.kb/` becomes `store.yaml` plus schemas.

## Open questions

1. **Store visibility.** `kb` refuses a link from a more widely shared store into a less widely shared one, so that a public store does not reveal a private record's id. Should `store.yaml` declare a visibility and `check` enforce the same rule?
2. **`source` and `document`.** `kb` has a `source` type for verbatim evidence. Is that a `document` with a `kind`, or a store-local type?
3. **Attachments in git.** Plain git is fine for a few hundred PDFs. Should the format also allow a `file` that points outside the store, such as to cloud storage?
4. **Vendored schemas.** Should a store copy the core schemas into `schemas/`, so that it validates without the package, at the cost of copies to keep current?
5. **Library field names.** The library exposes the common fields in camelCase and the type's own fields as written. Should it generate typed, camelCase interfaces for the core types instead?
