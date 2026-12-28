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

The [design](docs/design.md) states the format and the library's API. The CLI that it describes is not implemented yet.

## Writing a record

```typescript
const store = stores.stores[0];
const result = await store.create({
  fields: { 'record-type': 'entity', kind: 'person', title: 'Jane Doe' },
});
if (!result.ok) console.error(result.findings);
```

`create` mints the id, derives the filename's slug from the title, validates the record, and writes it only when it is valid. `createRecord(root, input)` does the same without opening the store, for an append to a large store.
