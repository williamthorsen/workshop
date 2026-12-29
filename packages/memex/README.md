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

A memex store is a directory of Markdown files with YAML frontmatter: people and organizations, events, tasks, documents, and assertions of what is known, each with a ULID, linked to one another by reference. A person, an agent, or a web app can read and edit the files directly, and git keeps their history. The library makes such a store safe to write: It validates every record against JSON Schemas that the package ships, resolves references across several stores, and reports each record that breaks the format.

The [design](docs/design.md) states the format, the library's API, and the CLI.

## Writing a record

```typescript
const store = stores.stores[0];
const result = await store.create({
  fields: { 'record-type': 'entity', kind: 'person', title: 'Jane Doe' },
});
if (!result.ok) console.error(result.findings);
```

`create` mints the id, derives the filename's slug from the title, validates the record, and writes it only when it is valid. `createRecord(root, input)` does the same without opening the store, for an append to a large store.

## Using a store from the command line

The package installs a `memex` command, through which an agent or a person reads, writes, and checks a store without writing any code. `memex store init` creates a store by writing its `store.yaml`; by default, each other command works on the store that contains the working directory:

```bash
memex store init --title Notes --scope 'What I know.'         # create a store in the working directory
memex store check --staged                                    # validate the files in the git index, as a pre-commit hook needs
memex record create entity --kind person --title 'Jane Doe'   # create a record and print its path
memex store fix --dry-run                                     # report the references that memex store fix would repair
```

`memex record create --from -` reads a whole record, frontmatter and body, from stdin, so that an agent writes a record with one command. `memex record view`, `list`, and `referrers` read records, `find` looks them up by an identifier, a contact, or an external ref, `task list` lists the open tasks by due date and marks the overdue ones, and every command prints JSON under `--json`. `memex <group> <command> --help` describes each command's flags and exit codes, and the [design](docs/design.md#cli) states what each command does.
