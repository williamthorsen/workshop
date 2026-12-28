<!-- readme-type: library -->

# @williamthorsen/memex

A standard format for stores of linked records, kept as plain files in a git repository, and a library that reads, writes, and validates them.

```typescript
import { openStores } from '@williamthorsen/memex';

const stores = await openStores(['./my-store']);
for (const finding of await stores.validate()) console.log(finding.path, finding.code, finding.message);
```

<!-- section:release-notes --><!-- /section:release-notes -->

## Installation

```bash
pnpm add @williamthorsen/memex
```

Node 24.16 or later is required.

## What it is for

A memex store is a directory of Markdown files with YAML frontmatter: people and organizations, events, documents, and assertions of what is known, each with a ULID, linked to one another by reference. A person, an agent, or a web app can read and edit the files directly, and git keeps their history. The library makes such a store safe to write: It validates every record against JSON Schemas that the package ships, resolves references across several stores, and reports each record that breaks the format.

The [design](docs/design.md) states the format, the library's API, and the CLI. Of the CLI's commands, `memex check` and `memex new` are implemented so far.

## Writing a record

```typescript
const store = stores.stores[0];
const result = await store.create({
  fields: { 'record-type': 'entity', kind: 'person', title: 'Jane Doe' },
});
if (!result.ok) console.error(result.findings);
```

`create` mints the id, derives the filename's slug from the title, validates the record, and writes it only when it is valid. `createRecord(root, input)` does the same without opening the store, for an append to a large store.

## Checking a store from the command line

The package installs a `memex` command. `memex check` validates the store that contains the working directory, prints each finding, and exits 1 when one is an error:

```bash
memex check                 # the store around the working directory
memex check --staged        # the files in the git index, as a pre-commit hook needs
memex check --tree HEAD~1   # the files of a commit
```

It takes several store directories to check them together, so that references between them resolve, and `--json` prints the findings as one JSON document. `memex check --help` describes every flag and exit code.

## Creating a record from the command line

`memex new` creates a record in the store that contains the working directory, validates it as `memex check` would, and prints the new file's path. A record that fails validation is not written: Its findings print on stderr, and the command exits 1.

```bash
memex new entity --kind person --title 'Jane Doe'
memex new assertion --from - <<'EOF'
---
title: Water boils at 100 °C at sea level
---
Measured at 101.325 kPa.
EOF
```

`--from` reads a whole record from a Markdown file with frontmatter, or from stdin when given `-`, so that an agent writes a record with one command. `memex new --help` describes every flag.
