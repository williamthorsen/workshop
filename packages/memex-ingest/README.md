<!-- readme-type: library -->

# @williamthorsen/memex-ingest

Turns new items from an external source, such as email, into records of a [memex](../memex) store: Code runs the loop, and a model judges each group of new items. The loop reads sources, keeps only the items that a source has not yielded before, drops excluded senders, and passes each group of new items to a judge within a budget of calls. Writing records and the Claude judge are not implemented yet.

```ts
import { createFeedSources, runIngest } from '@williamthorsen/memex-ingest';

const report = await runIngest({ storeDir: '.', sources: createFeedSources(feedText), judge });
```

`storeDir` is a store whose `ingest/config.yaml` sets at least `start` and `budget`. `feedText` is a JSON Lines feed of items. `judge` is any object with a `judge(group, context)` method that returns actions. The [design](docs/design.md#formats) states the config, feed, and state formats.

<!-- section:release-notes --><!-- /section:release-notes -->

## Installation

```bash
pnpm add @williamthorsen/memex-ingest
```

Node 24.16 or later is required.
