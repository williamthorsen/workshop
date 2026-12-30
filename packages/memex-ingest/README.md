<!-- readme-type: library -->

# @williamthorsen/memex-ingest

Turns new items from an external source, such as email, into records of a [memex](../memex) store: Code runs the loop, and a model judges each group of new items. The loop reads sources, keeps only the items that a source has not yielded before, drops excluded senders and labels, passes each group of new items and the related records to a judge within a budget of calls, and writes the judge's records through memex, each citing an evidence record of its items. Each group's records are committed with the state in the store's git repository, and the config's `after-commit` command, such as `git push`, runs after each commit, as the [design](docs/design.md#commits) states.

```ts
import { createClaudeJudge, createFeedSources, runIngest } from '@williamthorsen/memex-ingest';

const judge = createClaudeJudge({ model: 'claude-opus-5-5' });
const report = await runIngest({ storeDir: '.', sources: createFeedSources(feedText), judge });
```

`storeDir` is a store whose `ingest/config.yaml` sets at least `start` and `budget`. `feedText` is a JSON Lines feed of items. `judge` is the Claude judge, or any object with a `judge({ group, context, kinds })` method that returns `create`, `update`, and `propose` actions, as the [design](docs/design.md#judge) states. The config's `kinds` key lists what a run may write; the [design](docs/design.md#formats) states the config, feed, and state formats.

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

`run` judges each group with Claude, using the model that `judge.model` in `ingest/config.yaml` names, `claude-opus-5-5` by default:

```yaml
judge:
  model: claude-sonnet-5-5
```

The judge needs an Anthropic API credential: Sign in once with `ant auth login`, or, for a scheduled run on a machine without a sign-in, set `ANTHROPIC_API_KEY`. `run --dry-run` reports the records that a run would write without changing the store, and still calls the judge. `memex-ingest <command> --help` describes each command's output and exit codes, and the [design](docs/design.md#cli) states what each command does.

## Agent skill

The package ships a `run-memex-ingest` agent skill, which writes a store's `ingest/config.yaml` from its `store.yaml`, checks it without a model call, runs an ingestion with the developer's approval before each run, and diagnoses a run from its report. A repository adopts it by declaring the package in its `.agents/codeassembly.yaml`, then running `codeassembly sync`:

```yaml
packages:
  use: ['@williamthorsen/memex-ingest']
```

Then ask the agent to set up ingestion for the store, to run it, or to find out why a run failed.

<!-- section:release-notes --><!-- /section:release-notes -->

## Installation

```bash
pnpm add @williamthorsen/memex-ingest
```

Node 24.16 or later is required.
