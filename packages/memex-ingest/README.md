<!-- readme-type: library -->

# @williamthorsen/memex-ingest

Turns new items from an external source, such as email, into records of a [memex](../memex) store: Code runs the loop, and a model judges each group of new items. The loop reads sources, keeps only the items that a source has not yielded before, drops excluded senders and labels, optionally skips the groups that a local decision model scores as unlikely to lead to a record, as the [design](docs/design.md#triage) states, passes each other group of new items and the related records to a judge within a budget of calls, and writes the judge's records through memex, each citing an evidence record of its items. Each group's records are committed with the state in the store's git repository, and the config's `after-commit` command, such as `git push`, runs after each commit, as the [design](docs/design.md#commits) states.

```ts
import { createClaudeJudge, createFeedSources, runIngest } from '@williamthorsen/memex-ingest';

const judge = createClaudeJudge({ model: 'claude-opus-5-5' });
const report = await runIngest({ storeDir: '.', sources: createFeedSources(feedText), judge });
```

`storeDir` is a store whose `ingest/config.yaml` sets at least `start` and `budget`. `feedText` is a JSON Lines feed of items. `judge` is the Claude judge, or any object with a `judge({ group, context, kinds })` method that returns `create`, `update`, and `propose` actions, as the [design](docs/design.md#judge) states. The config's `kinds` key lists what a run may write; the [design](docs/design.md#formats) states the config, feed, and state formats.

`createGmailSource` reads a Gmail mailbox through the Gmail API. Its caller supplies an OAuth access token with the `gmail.readonly` scope; `memex-ingest run` mints those tokens itself, as [Reading Gmail](#reading-gmail) states:

```ts
import { createGmailSource, runIngest } from '@williamthorsen/memex-ingest';

const mail = createGmailSource({ id: 'mail', getAccessToken: async () => token });
const report = await runIngest({ storeDir: '.', sources: [mail], judge });
```

The [design](docs/design.md#gmail-source) states what the source reads and what an item's text contains.

## Running from the command line

The package installs a `memex-ingest` command, which works on the store that contains the working directory. `run` runs the loop over the [Gmail sources](#reading-gmail) that `ingest/config.yaml` declares and over a feed that a fetcher writes to a file or pipes in. `state show` prints where each source resumes, so that a fetcher knows what to fetch:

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

## Calibrating the triage

The [triage](docs/design.md#triage) skips a group that a local decision model scores below `triage.threshold`. `run --examples` labels each group by whether the judge acted on it and writes the examples in the triage's layout, and `triage question` prints the question, the two inputs from which decision-tools' `thor-decide calibrate` derives a threshold:

```bash
memex-ingest run --examples examples.jsonl --dry-run
memex-ingest triage question > question.json
thor-decide calibrate --question question.json --examples examples.jsonl
```

An examples run does not triage, so it judges every group within the budget. Groups that a judge has already judged become examples without a model call: `run --verdicts verdicts.jsonl --examples examples.jsonl --dry-run` replays the recorded actions of each group in place of the judge, as the [design](docs/design.md#triage) states.

## Reading Gmail

`memex-ingest auth gmail <account>` grants the package read-only access to a mailbox and stores the credential in the macOS keychain. It needs an OAuth client, which the mailbox's owner creates once in [Google Cloud console](https://console.cloud.google.com/):

1. Create a project and enable the Gmail API for it.
2. Configure its audience. A project created in [Personal mode](https://support.google.com/cloud/answer/15549945) serves only the account that created it and avoids both limits below, but the choice cannot be changed later. Otherwise, choose Internal for a Google Workspace account, or External for a personal account and then publish the app to In production: An External app left in Testing receives refresh tokens that expire after 7 days, and an unverified app in production shows Google's unverified-app warning at consent.
3. Add the `https://www.googleapis.com/auth/gmail.readonly` scope to its data access.
4. Create an OAuth client of type Desktop app and download its JSON.

Then authorize the mailbox, consenting in the browser that the command opens:

```bash
memex-ingest auth gmail me@example.com --client ~/Downloads/client_secret.json
```

A later run of the command for the same address reuses the stored client, so `--client` is needed only once. `memex-ingest auth gmail --help` states what the command stores and how it fails.

Declare the mailbox as a source in `ingest/config.yaml`, and `memex-ingest run` reads it with the stored credential, without a feed:

```yaml
sources:
  mail:
    type: gmail
    account: me@example.com
```

The [design](docs/design.md#config) states the keys of a source.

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
