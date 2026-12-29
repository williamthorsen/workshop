# memex-ingest: design

Status: Not implemented. The open questions at the end are the ones on which a decision is still needed.

## Purpose

memex-ingest turns new items from an external source into records of a [memex](../../memex/docs/design.md) store. Code runs the loop, and a model judges each group of new items. Email through Gmail is the first source, not the subject of the package.

## Non-goals

- **Not an agent loop.** Code decides what runs and in what order; the model only judges.
- **Not a record format.** memex defines the format, so the package does not define any item types.
- **Not a ledger.** An amount is a field of a store's own type, as memex's [non-goals](../../memex/docs/design.md#non-goals) state.
- **Not a mail client.** It reads items and never sends, files, or deletes them.
- **Not website monitoring.**

## Terms

- **Item:** What a source yields: a source id, an id, a group id such as a thread, a time, an optional `occurred-at` for when its subject happened, a sender, labels, and text. The text names an item's attachments and excludes their content.
- **Group:** The new items of one run that share a source and a group id.
- **Writable kind:** A record type and kind that [`store.yaml`](../../memex/docs/design.md#storeyaml) declares and the ingest config lists, with guidance for the model and the actions that a run may take on it.
- **Evidence record:** The one record, by default a [`document`](../../memex/docs/design.md#document), that represents an item which led to a write.
- **Action:** `create`, `update`, or `propose`, naming the items on which it rests. The run reports a proposal and never writes it.

## Structure

### Loop

1. **Source:** Read the items that are new since the source's cursor.
2. **Prefilter:** Drop the items of excluded senders, which are never sent to the model.
3. **Context:** Gather the records that the config adds for each group, up to its stated bound.
4. **Judge:** Make one model call per group, within the run's budget of calls, and receive its actions.
5. **Validate and write:** Check each action against the writable kinds and the records that the context supplied, set the record's provenance from the items, and write it through memex.
6. **Commit:** Commit the records with the state.
7. **Report:** Print what the run wrote and what it proposes.

### Files in the store

- `ingest/config.yaml`: The sources, the writable kinds, the context bound, the budget, the excluded senders, the age below which a run that finds nothing new leaves a read time unwritten, and the command that runs after each commit.
- `ingest/state.json`: Per source, a cursor, a watermark, and a read time.

### Seams

Each seam is replaceable by a fake.

- **`Source`:** Returns items, a new cursor, and whether the read was complete. The first source reads a feed of items from a file or stdin, so that an agent or a script can fetch from a system that the package cannot reach.
- **`Judge`:** Takes a group and its context and returns actions. Claude is the only implementation.
- **`StoreSet`:** memex's store, as `openStores` returns it.

## CLI

The binary is `memex-ingest`.

- `run [--source <id>] [--dry-run] [--item <id>]`: Runs the loop, for every source or one. `--dry-run` judges without writing, and `--item` with it explains the judgment of one item.
- `state`: Prints each source's cursor, watermark, and read time.
- `auth <source>`: Stores the credentials of a source.

## Decisions

| Decision                                                                                                                            | Reason                                                                                                                                      |
| ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| A feed source that reads items from a file or stdin                                                                                 | It reaches any system that something else can fetch, and it is the format of test fixtures                                                  |
| Sources are declared in the config or named by a feed, not derived from records by a rule                                           | A fetcher that reads the records can derive its own sources, and a rule language in the config would duplicate that                         |
| One judgment per group per run, not per item                                                                                        | The judge sees a whole exchange, and a busy thread costs one call                                                                           |
| A source reports whether its read was complete                                                                                      | A source that cannot prove completeness is judged as far as it goes and keeps its cursor and watermark                                      |
| A writable kind lists the actions that a run may take on it                                                                         | A store whose records of a kind are immutable allows `create` only, and the package does not know which types those are                     |
| The config can add records to the context, up to a stated bound                                                                     | Judging that a fact is already recorded needs the records that state it, and the bound sets the cost of a call                              |
| `propose` beside `create` and `update`                                                                                              | A run reports what it saw and may not write, such as an unknown sender's entity or a source that no record links                            |
| The run sets `sources`, `external-refs`, and the evidence record from the item                                                      | A hostile item cannot make a record cite something else                                                                                     |
| A budget of model calls per run                                                                                                     | A backfill or a flood stops judging, and each unfinished source keeps its cursor                                                            |
| A run refuses files with uncommitted changes, checks its own files before a commit, and runs a configured command after each commit | A commit never includes someone else's edits, an invalid group is restored, and a failed push stops the run                                 |
| A run that finds nothing new does not write a read time younger than a stated age                                                   | A read time alone would otherwise create a commit on every run                                                                              |
| Code runs the loop; the model judges                                                                                                | The deterministic steps cost no tokens, behave the same on every run, and can be tested                                                     |
| Writable kinds come from `store.yaml`, not from schemas in the ingest config                                                        | One schema serves the model, memex's validation, and an app                                                                                 |
| Each acted-on item gets an evidence record that names the item in `external-refs`                                                   | A task's [`closed-by`](../../memex/docs/design.md#task) takes record references, and finding the records of a thread needs a record to find |
| The evidence record does not store the item's body                                                                                  | memex keeps sensitive personal data out, and the source keeps the original                                                                  |
| An action updates only a record that the context supplied                                                                           | It bounds what a hostile item can make the model change                                                                                     |
| Closing is an `update`, not an action of its own                                                                                    | The package then knows nothing about tasks or any other type                                                                                |
| Amounts are a store's own field                                                                                                     | memex is not a ledger, and the package does not know about money                                                                            |
| An excluded sender is never sent to the model                                                                                       | The prefilter is the privacy control                                                                                                        |
| `Judge` is the provider seam                                                                                                        | Tests need the seam anyway; Claude is the only implementation                                                                               |
| `run --dry-run --item` explains one item, in place of a stored log of judged items                                                  | Idempotency comes from the cursor and the evidence records, so a log would exist only for diagnosis                                         |
| The Gmail API, not IMAP                                                                                                             | Categories and thread ids arrive as data; IMAP can be a later source                                                                        |
| Records and state are committed together                                                                                            | A crash cannot leave the state ahead of the records                                                                                         |
| Scheduling is left to the user                                                                                                      | A run can be scheduled by any means                                                                                                         |

## Open questions

1. **Credentials.** Where does `auth` store a source's credentials, given that `secret-tools` does not have a library export?
2. **Judgment provenance.** Should an evidence record state the model and the version of the instructions that judged it, so that a later run can judge older items again?
