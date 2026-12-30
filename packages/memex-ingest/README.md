<!-- readme-type: library -->

# @williamthorsen/memex-ingest

Turns new items from an external source, such as email, into records of a [memex](../memex) store: Code runs the loop, and a model judges each group of new items. The loop reads sources, keeps only the items that a source has not yielded before, drops excluded senders and labels, and passes each group of new items to a judge within a budget of calls. Writing records and the Claude judge are not implemented yet.

```ts
import { createFeedSources, runIngest } from '@williamthorsen/memex-ingest';

const report = await runIngest({ storeDir: '.', sources: createFeedSources(feedText), judge });
```

`storeDir` is a store whose `ingest/config.yaml` sets at least `start` and `budget`. `feedText` is a JSON Lines feed of items. `judge` is any object with a `judge(group, context)` method that returns actions. The [design](docs/design.md#formats) states the config, feed, and state formats.

`createGmailSource` reads a Gmail mailbox through the Gmail API. Its caller supplies an OAuth access token with the `gmail.readonly` scope, because the command line cannot yet authorize a mailbox:

```ts
import { createGmailSource, runIngest } from '@williamthorsen/memex-ingest';

const mail = createGmailSource({ id: 'mail', getAccessToken: async () => token });
const report = await runIngest({ storeDir: '.', sources: [mail], judge });
```

The [design](docs/design.md#gmail-source) states what the source reads and what an item's text contains.

## Running from the command line

The package installs a `memex-ingest` command, which works on the store that contains the working directory. `state show` prints where each source resumes, so that a fetcher knows what to fetch; `run` runs the loop over a feed that the fetcher writes to a file or pipes in:

```bash
memex-ingest state show --json | jq -r '.sources[] | select(.id == "mail") | .cursor'
fetch-mail | memex-ingest run --feed - --source mail
```

This release does not include a judge, so `run` refuses to start. `memex-ingest <command> --help` describes each command's output and exit codes, and the [design](docs/design.md#cli) states what each command does.

<!-- section:release-notes --><!-- /section:release-notes -->

## Installation

```bash
pnpm add @williamthorsen/memex-ingest
```

Node 24.16 or later is required.
