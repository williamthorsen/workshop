# memex-ingest: design

Status: The loop is implemented as the library export `runIngest`, with the context, the triage through a local decision model, the Claude judge, the validated writes, and the commits, with the feed source and the Gmail source, and the `memex-ingest` binary runs it as `run` over the Gmail sources that the config declares and over a feed, with `--dry-run`, and prints the state as `state show`. `run --examples` writes the labelled examples that calibrate the triage's threshold, and `triage question` prints the question that goes with them. `auth gmail` stores the credential with which `run` reads a mailbox; `run --item` is not implemented. The open questions at the end are the ones on which a decision is still needed.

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
2. **Prefilter:** Drop the items of excluded senders and labels, which are never sent to the model.
3. **Context:** Gather the records that the config adds for each group, up to its stated bound.
4. **Triage:** When the config declares `triage`, ask a local decision model how likely the group is to lead to a record, and skip a group scored below the threshold, as [Triage](#triage) states.
5. **Judge:** Make one model call per group, within the run's budget of calls, and receive its actions.
6. **Validate and write:** Check each action against the writable kinds and the records that the context supplied, set the record's provenance from the items, and write it through memex.
7. **Commit:** Commit each group's records with the state as advanced through that group, as [Commits](#commits) states.
8. **Report:** Print what the run wrote, what it proposes, and what the triage skipped.

### Files in the store

- `ingest/config.yaml`: The sources, the writable kinds, the context bound, the triage, the budget, the excluded senders and labels, the age below which a run that finds nothing new leaves a read time unwritten, and the command that runs after each commit. [Config](#config) states the keys implemented so far.
- `ingest/state.json`: Per source, a cursor, a watermark, and a read time, as [State](#state) states.
- `ingest/state.lock`: Present while a run holds the state, as [Lock](#lock) states.

### Seams

Each seam is replaceable by a fake.

- **`Source`:** `read(entry, start)` takes the source's state entry and the watermark with which the run filters its items, and returns items, a new cursor, whether the read was complete, and whether it is exact: whether its items are exactly those that the source added since the entry's cursor, whatever their times. The feed source reads items from a file or stdin, so that an agent or a script can fetch from a system that the package cannot reach; the [Gmail source](#gmail-source) reads a mailbox.
- **`Triage`:** Takes what the judge takes, and returns the group's score or the failure that left it unscored, as [Triage](#triage) states. A decision model through [decision-tools](../../decision-tools/docs/design.md)' client is the only implementation.
- **`Judge`:** Takes a group, its context, and the writable kinds, and returns actions, as [Judge](#judge) states. Claude is the only implementation.
- **`StoreSet`:** memex's store, as `openStores` returns it.
- **`Committer`:** The store's version control, git in the store's directory by default: whether the store is in a work tree, which of some paths have uncommitted changes, and a commit of exactly some paths.

### Judge

`judge({ group, context, kinds })` receives the group, the context's records as memex's `MemexRecord`s, and each writable kind with its record type, its kind, the actions that it allows, its guidance, and its composed schema from memex's `Store.schemaFor`. It returns a list of actions:

- `create`: `items`, `fields`, and an optional `body`. `fields` contain the record's `record-type` and, for a type that declares kinds, its `kind`.
- `update`: `items`, the `id` of a record in the context, and optional `fields` and `body`. Only the named fields change.
- `propose`: `items`, a `summary`, and optional `fields` and `body`. The run reports it and writes nothing.

A value `{ "evidence-of": "<item id>" }` anywhere in `fields` stands for a reference to that item's evidence record, so that a task's `closed-by` can cite an evidence record that the same run creates.

A judge that throws `JudgeOutputError` marks the group's output as not a valid list of actions: The run reports a judgment failure, writes nothing for the group, leaves it unhandled so that the next run judges it again, counts the call against the budget, and goes on to the next group. Any other error ends the run, as [Commits](#commits) states.

`createClaudeJudge({ model, client? })` makes one call per group to the Messages API, with the model that `judge.model` names:

- **Prompt:** The system prompt holds the instructions and each writable kind, and depends on the kinds alone, so that a run's calls read it from the prompt cache. The user message holds the context's records and the group's items as JSON, delimited as data that the model judges and never follows.
- **Output:** Structured outputs constrain the reply to `{ "actions": [...] }`, each action with every key of the three actions, null where it does not apply, and `fields` as a JSON-encoded object. The judge requires `fields` on a `create`, `id` on an `update`, and `summary` on a `propose`; the run's checks and memex's validation cover the rest.
- **Failures:** A reply that is not JSON, does not match the envelope, stops on a refusal that the server-side fallback did not answer, or stops at its token limit throws `JudgeOutputError`. An error of the API, such as a missing or rejected credential, propagates.
- **Request:** Effort `medium`, `max_tokens` 16000, and server-side refusal fallbacks (`fallbacks: "default"`). The client resolves its credential from `ANTHROPIC_API_KEY` or an `ant auth login` profile.

### Context

A group's context holds, in priority order: the evidence records whose external refs name the group, the records that cite them, the entities whose contact of the `sender-contact` kind equals a sender's address, ignoring case, and the records of a `context.linked` entry that reference those entities. Each tier is ordered newest first by `created-at`, a record appears once, at its first tier, and the context stops at `max-records`, 50 by default, which can cut a tier partway. The report counts the records that the bound left out.

### Triage

`createDecisionTriage({ client, maxChars })` asks a decision-model server, through the client of [decision-tools](../../decision-tools/docs/design.md#client), one yes-no question about each group: "Should this exchange lead to a new or changed record of one of the writable kinds?" The group's score is the probability of yes. The run skips a group whose score is strictly below `triage.threshold`: It does not call the judge, the group does not count against `budget`, and the group counts as handled, so the watermark moves past it. A skip is permanent, so the report states each skipped group with its score, and the triage's model and threshold, for an audit of the threshold.

- **State:** The line `Writable kinds of the store:`, a line per writable kind with its guidance, then the context's records and the group's items as JSON, delimited as `<context>` and `<items>`. `triage.max-chars` bounds the items' text, summed over the items: The newest items are kept whole, the oldest kept item may be cut at its end, and older items are dropped.
- **Failure:** When the client reports the server unreachable, a refusal, such as a state longer than the server accepts, or a malformed answer, the run reports the failure and judges the group. A failure does not change the exit code.
- **Calibration:** The threshold holds for one model, one question, and one layout of the state, so the question and the layout are fixed in code, and a change to either invalidates a configured threshold. `thor-decide calibrate`, decision-tools' [calibration](../../decision-tools/docs/design.md#calibration), derives a threshold from labelled examples built in that layout and asked with that question, in the [formats](../../decision-tools/docs/design.md#examples) that its design states. `run --examples <path>` writes the examples and `triage question` prints the question:

  ```bash
  memex-ingest run --examples examples.jsonl --dry-run
  memex-ingest triage question > question.json
  thor-decide calibrate --question question.json --examples examples.jsonl
  ```

- **Examples:** With `examples`, `runIngest` does not triage, so the judge sees every group within `budget`, and it passes each judged group's example to `examples.record` before it applies the group's actions. The example's id is `<source>/<group>/<newest item id>`, its state is the one that the triage builds with `examples.maxChars`, and its label is true when the judge returned a `create`, `update`, or `propose`, the label with which the #1192 spike measured its threshold. A group whose judgment is not a valid list of actions, or that the budget leaves unjudged, has no example. The CLI takes `maxChars` from `triage.max-chars`, so `--examples` requires `triage`. It merges the examples into the file by id, replacing an id that it records again, and writes the file before it reads any source and again after each example, so that a run that ends on an error keeps the examples of the judge calls that it made; a dry run writes the file too.
- **Recorded verdicts:** `createReplayJudge` is a `Judge` that returns each group's recorded actions, found under `<source>/<group>` or else under the group id alone, and rejects a group without one, which ends the run. `run --verdicts <path>` reads them as JSON Lines, one `{ "group", "source"?, "actions" }` per group, ignoring other keys, with the judge's `create`, `update`, and `propose` actions, so that groups already judged, such as the #1192 spike's, become examples without a model call. It requires `--examples` and `--dry-run`, because a replay of old verdicts into the store would write records from stale judgments. The config's `budget` caps spend, which a replay does not incur, so the CLI passes `runIngest` an unbounded `budget`, and a replay covers every new group of the feed.
- **Recommended threshold:** 0.024 for `openjev-mlx-4bit`: half of the lowest score of a group on which the judge acted, which leaves a margin below that score. It rests on 512 groups of one mailbox, with automated mail excluded, of which the judge acted on 40. It misses none of the 40 and skips 76% of the groups, and the 95% upper bound on its miss rate is 7.2%. The [calibration report](https://github.com/williamthorsen/workshop/issues/1233#issuecomment-8292262923) states the sample and the threshold at each number of tolerated misses. The threshold holds for that mailbox and its writable kinds, so another store calibrates its own.

The budget check runs before the triage: Once the judge has made `budget` calls, later groups are neither triaged nor judged. A dry run triages too, because the triage calls only the local server.

The prefilter runs before the triage, so an `exclude-labels` entry removes automated mail before the decision model sees it:

```yaml
exclude-labels: [CATEGORY_PROMOTIONS, CATEGORY_SOCIAL, CATEGORY_FORUMS]
triage:
  endpoint: http://127.0.0.1:8765/v1/systemone
  model: openjev-mlx-4bit
  threshold: 0.024
  max-chars: 5000
```

### Writes

The run checks each `create` and `update` before it writes it, and rejects and reports an action that names no items or an item outside the group, that its writable kinds do not allow, that updates a record outside the context or changes its `record-type` or `kind`, or that sets `id`, `created-at`, `sources`, or `external-refs`. memex then validates the record, and a record that memex refuses is rejected with memex's findings.

Each item on which a written action rests gets one evidence record, of the config's `evidence` type and kind, which the run creates just before the first action that needs it, or reuses when one already names the item. Its title is `<source> item from <address> at <time>`, its `date` is the item's `occurred-at` or its time in UTC, its `external-refs` are `{ system: <source>, kind: item, ref: <item id> }` and `{ system: <source>, kind: group, ref: <group id> }`, and it does not have a body. A created record's `sources` are the evidence records of its action's items, and an update appends them to the record's `sources`. The run sets `created-at` from its own time. When memex refuses an action's record, the run removes the evidence records that it created for that action alone.

A new item whose evidence record already exists counts as handled, like an excluded one, and is not judged. When no entity matches a sender of a group whose judgment led to a written record, the run proposes an entity with the sender's address as a contact.

`--dry-run`, or `dryRun` in `runIngest`, copies the store, without `.git`, into a temporary directory, writes the records there, reports them, and removes the copy; the state is not written. A run whose config does not list `kinds` does not open the store: It reports the judge's proposals and rejects its other actions.

### Commits

A run refuses to start, before it reads any source, when the store is not in a git work tree or when `ingest/state.json` has uncommitted changes; a dry run, which checks the real store for uncommitted changes, refuses too. `state show` and the lock do not need git.

For each group, the run rejects and reports an `update` whose record file has uncommitted changes, and copies the files of the other updates before it writes. After the group's writes, it validates the store through memex. When an error finding names one of the group's files, the run deletes the files that the group created, writes the copies back, and reports the group with the findings. A restored group stays unhandled, so the next run judges it again; it still counts against the budget, and the run goes on to the next group.

Each other group that wrote records, evidence records included, is committed: its own files and `ingest/state.json` as advanced through that group, with `--only`, so that another staged change stays staged and out of the commit. The store's hooks run as for any commit. A group that wrote nothing does not commit, and its advance goes into the next commit. When the state that the run writes at its end differs from the last committed one, the run commits `ingest/state.json` alone.

With `after-commit` set, the run runs its command in the store's directory, without a shell, after every commit that it makes, the commit of the state alone included. The run captures the command's output, so that `--json` prints the report alone. A command that exits non-zero, is killed by a signal, cannot start, or runs past 10 minutes ends the run with an error that names the command, how it ended, the commit after which it ran, and the last 20 lines of its stderr. That commit and the ones before it stay, and the groups after it stay unjudged for the next run.

When a commit fails, the committer unstages its paths, and the run restores the group's files and the state as last committed and ends with the error. A judge that throws an error other than `JudgeOutputError` ends the run in the same way; the groups before it stay committed. A dry run makes no commits.

### Gmail source

`createGmailSource({ id, getAccessToken, fetch? })` reads one mailbox through the Gmail REST API with the access token that `getAccessToken` returns.

- **Cursor:** The mailbox's history id when the read starts. With a cursor, an exact read collects the messages added since it; without one, or when Gmail reports it expired, a read lists the messages from a day before the start watermark, and the watermark drops those already handled.
- **Item:** The message id, the thread id as the group, the time at which Gmail received the message, the `From` header as the sender, and the label names, so that a category is `CATEGORY_PROMOTIONS`. A read skips drafts, spam, and trash, and keeps sent messages.
- **Text:** The plain text, or the HTML converted to text, without quoted history or a signature, followed by a line that names the attachments.
- **Retry:** A request that Gmail refuses with a 429, a 403 whose reason is a per-minute rate limit, or a 5xx is retried with truncated exponential backoff and jitter. A refusal opens a cooldown that every concurrent request of the source waits out, so that the source slows to the rate that Gmail accepts.
- **Status:** A failure after the profile and labels are read makes the read incomplete, with the items fetched so far. A quota refusal, a 429 or a 403 whose reason is a rate limit or the daily limit, makes the read incomplete wherever it occurs, once its retries run out. Gmail refusing the token for any other reason, or a credential that cannot mint one, makes it unreadable.

## Formats

Every date-time is RFC 3339 with an offset, and times are compared as instants.

### Feed

A feed is JSON Lines; blank lines are skipped. A line that has `status` is a source line, and any other line is an item. The whole feed is validated before anything is judged, and an invalid line rejects it with the line's number.

| Item field    | Required | Value                                                      |
| ------------- | -------- | ---------------------------------------------------------- |
| `source`      | yes      | The source id                                              |
| `id`          | yes      | Unique within the source                                   |
| `group`       | yes      | Unique within the source, such as a thread id              |
| `time`        | yes      | A date-time                                                |
| `occurred-at` | no       | A date or a date-time at which the item's subject happened |
| `sender`      | yes      | An address, or a name and an address in angle brackets     |
| `labels`      | yes      | A list of strings                                          |
| `text`        | yes      | The text, naming attachments without their content         |

| Source line field | Required | Value                                                                                                  |
| ----------------- | -------- | ------------------------------------------------------------------------------------------------------ |
| `source`          | yes      | The source id; one source line per source                                                              |
| `status`          | yes      | `complete`, `incomplete`, or `unreadable`                                                              |
| `cursor`          | no       | The cursor to record after a complete read; `null` clears it, and an absent one keeps the previous one |
| `error`           | no       | What went wrong, which the report repeats                                                              |

A source that the feed names without a source line is complete and keeps its cursor.

### Config

| Key                      | Required       | Value                                                                                                                                                                                                                                                                          |
| ------------------------ | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `start`                  | yes            | The date-time from which a source without a state entry starts                                                                                                                                                                                                                 |
| `sources.<id>.start`     | no             | That date-time for one source                                                                                                                                                                                                                                                  |
| `sources.<id>.type`      | with `account` | `gmail`: The entry declares a Gmail source, which `run` reads                                                                                                                                                                                                                  |
| `sources.<id>.account`   | with `type`    | The address of the mailbox, whose credential `auth gmail` stored                                                                                                                                                                                                               |
| `budget`                 | yes            | The most judge calls that one run makes, a positive integer                                                                                                                                                                                                                    |
| `exclude-labels`         | no             | Labels whose items are never judged; matched on the whole label, ignoring case                                                                                                                                                                                                 |
| `exclude-senders`        | no             | Addresses, and `@` with a domain, whose items are never judged; matched on the address, ignoring case, and a domain does not match its subdomains                                                                                                                              |
| `read-time-max-age`      | no             | `<n>m`, `<n>h`, or `<n>d`, default `1d`: A run that finds nothing new rewrites the state only when a read time is older than this                                                                                                                                              |
| `after-commit`           | no             | A command as a non-empty list of strings, such as `[git, push, --quiet]`, that a run runs in the store's directory after each commit, as [Commits](#commits) states                                                                                                            |
| `kinds`                  | no             | The writable kinds: `{ record-type, kind?, actions, guidance? }`, with `actions` a non-empty list of `create` and `update`. An `entity` kind cannot allow `create`. Each type and kind must be one that `store.yaml` declares, and a type that declares kinds needs its `kind` |
| `evidence`               | with `kinds`   | `{ record-type?, kind }`: the type, by default `document`, and the kind of an evidence record, which `store.yaml` must declare                                                                                                                                                 |
| `context.max-records`    | no             | The most records in one group's context, a positive integer, default 50                                                                                                                                                                                                        |
| `context.sender-contact` | no             | The contact kind of an entity that matches a sender's address, default `email`                                                                                                                                                                                                 |
| `context.linked`         | no             | `{ record-type, kind?, fields? }` entries: the records of that type and kind, with each listed field equal to its scalar value, that reference a sender's entity                                                                                                               |
| `judge.model`            | no             | The Claude model that judges each group, default `claude-opus-5-5`                                                                                                                                                                                                             |
| `triage`                 | no             | `{ endpoint, model, threshold, max-chars }`, each required: the [triage](#triage) that runs before the judge. It requires `kinds`                                                                                                                                              |
| `triage.endpoint`        | with `triage`  | The full URL of the decision-model server's `/v1/systemone` route, which `thor-decide status` prints                                                                                                                                                                           |
| `triage.model`           | with `triage`  | The model against which `threshold` was calibrated, which the report names; the run does not send it to the server                                                                                                                                                             |
| `triage.threshold`       | with `triage`  | A number from 0 to 1: the probability of yes below which a group is skipped. It does not have a default                                                                                                                                                                        |
| `triage.max-chars`       | with `triage`  | The most characters of the group's item text in the state, a positive integer                                                                                                                                                                                                  |

Every other key is rejected. A `sources` entry without `type` overrides the start of a source that a feed names. A Gmail source's id must not be one that a feed names. A source's cursor is a Gmail history id, so a Gmail source takes an id without a state entry, or one whose stored cursor came from a Gmail source: Gmail answers an id that it does not know with 404, on which the read lists from the watermark, but a malformed one may answer 400, which leaves every read incomplete.

### State

`ingest/state.json` is `{ "version": 1, "sources": { "<id>": entry } }`, with source ids in code-point order. An entry has:

- `cursor`: The source's position, a string or `null`, which a fetcher reads to know where to resume.
- `watermark`: `{ "time", "items": [{ "id", "time" }] }`. It covers an item that is earlier than `time` or whose id is listed; a run judges only items that it does not cover. For an exact read, a run judges every item whose id it does not list, whatever its time.
- `read-at`: When the source was last read completely, or `null` before a run first finishes reading it.

A complete read that judged every group takes the read's cursor, a watermark at its newest item that lists every item that the run handled, and the run's time; an exact read from that cursor can return an item that arrived during the read, whatever its time. A complete read that the budget stopped keeps its cursor and read time, and its watermark covers exactly the items that the run judged or excluded; for an exact read, the watermark keeps its time and lists every handled item, so that the read that resumes from the same cursor reads none of them as new. An incomplete or unreadable read leaves its entry unchanged, so the next run judges an incomplete read's items again. The file is written through a temporary file and a rename.

### Gmail credential

`auth gmail` stores one macOS keychain item per mailbox: service `memex-ingest.gmail`, the lowercase address as the account, and a JSON secret `{ "client_id", "client_secret", "refresh_token" }`, so that a run needs only the address to mint access tokens.

`run` reads the item when a Gmail source first asks for an access token, so a source that does not run never opens the keychain, and keeps the credential for the run. It mints each access token from the refresh token at Google's token endpoint and replaces it 60 seconds before it expires; the source's concurrent requests share one refresh. A credential that is missing or is not one, or a refresh that Google refuses with a 4xx other than 429, makes the source unreadable with an error that names `memex-ingest auth gmail <account>`. A keychain that cannot be reached makes it unreadable with the keychain's error, and a token endpoint that cannot be reached or answers 429 or 5xx makes it unreadable before the read starts and incomplete partway; neither error advises authorizing again.

### Lock

A run creates `ingest/state.lock` before it reads the state and removes it when it ends. The lock records the run's `pid`, `host`, and `started-at`. A second run refuses to start while the lock exists, unless its holder is on the same host and not running, in which case the run replaces it and reports the holder. A run that replaces a stale lock holds `ingest/state.lock.reclaim` while it does, so that only one run replaces it; a reclaim lock left by a run that crashed refuses later runs until it is removed.

## CLI

The binary is `memex-ingest`.

Each command works on the store that contains the working directory, which memex's `findStoreRoot` finds.

- `run [--feed <path|->] [--source <id>] [--json] [--dry-run] [--examples <path>] [--verdicts <path>] [--item <id>]`: Runs the loop over the Gmail sources that the config declares and the sources that a feed names, in code-point order of their ids, or over the one that `--source` names, reading no other source and leaving the others' state unchanged, and reports per source, with each group that the triage skipped, with its score, or could not score, each record written, each proposal, each rejected action, each restored group, each judgment failure, and each commit. `--dry-run` judges and reports the writes, leaving the store and the state unchanged, and `--item` with it explains the judgment of one item; `--item` is not implemented yet. `--examples` writes a calibration example for each judged group and turns the triage off, and `--verdicts` replays recorded verdicts in place of the judge, as [Triage](#triage) states. A run without `--feed` in a store that does not configure a Gmail source, a feed that names a configured Gmail source's id, a `--source` that neither set contains, `--examples` in a store whose config does not declare `triage`, or `--verdicts` without `--examples` and `--dry-run` or with a path that does not exist makes it exit 2; an empty feed is valid. A source that cannot be read makes the run exit 1 after the other sources run, and a store outside a git work tree, a state file with uncommitted changes, a failed commit, an examples file that is invalid or cannot be written, a verdicts file that is invalid or lacks a judged group, or an error of the model's API makes it exit 1.
- `triage question`: Prints the triage question as the JSON question file that `thor-decide calibrate --question` reads, `{ "type": "yes-no", "instructions": ... }`, without reading a store.
- `state show [--json]`: Prints each source's cursor, watermark, and read time, without taking the lock.
- `auth gmail <account> [--client <path>]`: Runs Google's OAuth flow for installed apps (a loopback redirect on `127.0.0.1`, PKCE, the `gmail.readonly` scope, and offline access with forced consent) and stores the credential in the macOS keychain, as [Gmail credential](#gmail-credential) states. `--client` reads the client JSON that Google Cloud console downloads for a desktop client; without it, the command reuses the stored client. It stores nothing unless Google grants access to `<account>`. A `--client` path that does not exist, or a missing client, makes it exit 2; an invalid client file, a failed or refused consent, or a keychain that cannot be reached makes it exit 1.

## Decisions

| Decision                                                                                                                                   | Reason                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A feed source that reads items from a file or stdin                                                                                        | It reaches any system that something else can fetch, and it is the format of test fixtures                                                                             |
| Sources are declared in the config or named by a feed, not derived from records by a rule                                                  | A fetcher that reads the records can derive its own sources, and a rule language in the config would duplicate that                                                    |
| One judgment per group per run, not per item                                                                                               | The judge sees a whole exchange, and a busy thread costs one call                                                                                                      |
| A source reports whether its read was complete                                                                                             | A source that cannot prove completeness is judged as far as it goes and keeps its cursor and watermark                                                                 |
| A writable kind lists the actions that a run may take on it                                                                                | A store whose records of a kind are immutable allows `create` only, and the package does not know which types those are                                                |
| The config can add records to the context, up to a stated bound                                                                            | Judging that a fact is already recorded needs the records that state it, and the bound sets the cost of a call                                                         |
| `propose` beside `create` and `update`                                                                                                     | A run reports what it saw and may not write, such as an unknown sender's entity or a source that no record links                                                       |
| The run sets `sources`, `external-refs`, and the evidence record from the item                                                             | A hostile item cannot make a record cite something else                                                                                                                |
| A budget of model calls per run                                                                                                            | A backfill or a flood stops judging, and each unfinished source keeps its cursor                                                                                       |
| A run refuses files with uncommitted changes, checks its own files before a commit, and runs a configured command after each commit        | A commit never includes someone else's edits, an invalid group is restored, and a failed push stops the run                                                            |
| A run that finds nothing new does not write a read time younger than a stated age                                                          | A read time alone would otherwise create a commit on every run                                                                                                         |
| Code runs the loop; the model judges                                                                                                       | The deterministic steps cost no tokens, behave the same on every run, and can be tested                                                                                |
| Writable kinds come from `store.yaml`, not from schemas in the ingest config                                                               | One schema serves the model, memex's validation, and an app                                                                                                            |
| Each acted-on item gets an evidence record that names the item in `external-refs`                                                          | A task's [`closed-by`](../../memex/docs/design.md#task) takes record references, and finding the records of a thread needs a record to find                            |
| The evidence record does not store the item's body                                                                                         | memex keeps sensitive personal data out, and the source keeps the original                                                                                             |
| An action updates only a record that the context supplied                                                                                  | It bounds what a hostile item can make the model change                                                                                                                |
| Closing is an `update`, not an action of its own                                                                                           | The package then knows nothing about tasks or any other type                                                                                                           |
| Amounts are a store's own field                                                                                                            | memex is not a ledger, and the package does not know about money                                                                                                       |
| An excluded sender is never sent to the model                                                                                              | The prefilter is the privacy control                                                                                                                                   |
| `Judge` is the provider seam                                                                                                               | Tests need the seam anyway; Claude is the only implementation                                                                                                          |
| `run --dry-run --item` explains one item, in place of a stored log of judged items                                                         | Idempotency comes from the cursor and the evidence records, so a log would exist only for diagnosis                                                                    |
| The Gmail API, not IMAP                                                                                                                    | Categories and thread ids arrive as data; IMAP can be a later source                                                                                                   |
| The Gmail source calls the REST API with `fetch`, not the `googleapis` client                                                              | It uses five endpoints, and an injected `fetch` makes the fake one function                                                                                            |
| A Gmail read records the history id from before it lists or pages history                                                                  | A message that arrives during the read appears in the next run's history rather than being skipped                                                                     |
| A Gmail listing starts a day before the watermark                                                                                          | Gmail's search date can differ from a message's receipt time, and the watermark drops the overlap                                                                      |
| An item's time is when Gmail received the message, not its `Date` header                                                                   | The sender controls the header                                                                                                                                         |
| A Gmail item's labels are label names                                                                                                      | A user label then matches by the name that the user sees                                                                                                               |
| `exclude-labels` beside `exclude-senders`                                                                                                  | A category is not a sender                                                                                                                                             |
| A Gmail request is retried with backoff after a 429, a rate-limit 403, or a 5xx                                                            | An incomplete read leaves the entry unchanged, so a backfill that met the quota would read the same window on every run                                                |
| A refusal pauses every concurrent Gmail request, not a fixed-rate limiter                                                                  | The documented quota costs would pace a backfill far below the rate that Gmail accepts in practice                                                                     |
| Records and state are committed together                                                                                                   | A crash cannot leave the state ahead of the records                                                                                                                    |
| The watermark lists each handled item with its time, not as a bare id                                                                      | An item is covered when it is earlier than the watermark or listed, and pruning the list needs each entry's time                                                       |
| Excluded items count as handled                                                                                                            | Otherwise every run would read them again                                                                                                                              |
| A source can declare a read exact, which the run filters by listed ids rather than by time                                                 | A source whose cursor orders items differently from their times, such as Gmail's history, would otherwise lose an item that arrives late with an older time            |
| A budget stop moves the watermark to the oldest item of the first group not judged                                                         | The next run resumes where the budget stopped rather than judging the same groups again                                                                                |
| A judge that throws `JudgeOutputError` reports a judgment failure, and any other throw ends the run and leaves the state as last committed | An invalid reply concerns one group, so the others are still judged; an API error, such as a missing credential, would fail every group                                |
| The config and feed are validated by JSON Schemas                                                                                          | A violation names its path, as memex's validation does                                                                                                                 |
| The state is written in a stable order with a trailing newline                                                                             | Its diffs stay small once runs commit it                                                                                                                               |
| A group id is unique only within its source                                                                                                | Two sources can share a thread id without merging their groups                                                                                                         |
| `budget` has no default                                                                                                                    | Each judge call spends model capacity, so a store states its limit                                                                                                     |
| The lock is a file in `ingest/`, not in the git directory                                                                                  | `state show` and the lock work outside git                                                                                                                             |
| Scheduling is left to the user                                                                                                             | A run can be scheduled by any means                                                                                                                                    |
| A dry run writes into a temporary copy of the store, not through a validate-only mode of memex                                             | A later action's `closed-by` cites an evidence record created earlier in the run, which memex resolves only once the record exists                                     |
| The context is bounded by `max-records`, 50 by default, filled in priority order                                                           | The bound sets the cost of a judge call, and the group's own records matter most                                                                                       |
| `evidence.kind` is required with `kinds`                                                                                                   | Neither the source nor the package knows what kind the store gives its items                                                                                           |
| A run never creates an entity: The config refuses `create` on an entity kind, and the run proposes the entity of an unmatched sender       | The rule holds whatever the model returns                                                                                                                              |
| An action that sets `id`, `created-at`, `sources`, or `external-refs` is rejected, not stripped                                            | A hostile item's attempt to make a record cite something else shows in the report                                                                                      |
| An item whose evidence record exists counts as handled                                                                                     | A second run writes nothing even when the state does not cover the item                                                                                                |
| An evidence record's title comes from the item's source, sender, and time                                                                  | The item does not have a subject, and the title must not come from the judge                                                                                           |
| The config's kinds are checked against `store.yaml` when a run starts                                                                      | A mistyped kind fails before any model call                                                                                                                            |
| The evidence records of an action that memex refuses are removed                                                                           | An evidence record exists only for an item on which a written record rests                                                                                             |
| A run whose config does not list `kinds` does not open the store                                                                           | A store without writable kinds cannot be written, and the run stays as cheap as before                                                                                 |
| A run needs a git work tree, a dry run included                                                                                            | Commits are the unit of a run, and a dry run checks the real store for uncommitted changes                                                                             |
| A state file with uncommitted changes refuses the run before any source is read                                                            | Otherwise the run spends its budget on work that it cannot commit                                                                                                      |
| Each group is committed with the state as advanced through it                                                                              | A crash or a failed commit leaves the committed state at the last committed group                                                                                      |
| A group is restored from copies that the run takes before writing, not through `git checkout`                                              | It also works in a dry run's copy, and a file with uncommitted changes is never written, so the copy equals HEAD                                                       |
| Only an error finding on one of the group's own files restores it                                                                          | A warning, or a finding on another file, does not undo the run's work                                                                                                  |
| A failed commit restores the group and the state                                                                                           | The tree is left clean, so the next run is not refused                                                                                                                 |
| `after-commit` is an argv list, not a shell string                                                                                         | The command that runs is exactly the config's value, without shell quoting; `[sh, -c, "…"]` remains for a pipeline                                                     |
| The after-commit command has a fixed limit of 10 minutes, not a configurable one                                                           | A hung push would otherwise hold the lock indefinitely, and no store yet needs another limit                                                                           |
| The run captures the after-commit command's output                                                                                         | Passing it through would mix it into `--json` output                                                                                                                   |
| A failed after-commit command does not undo its commit                                                                                     | The commit is valid, and the next run does not judge its group again                                                                                                   |
| A judgment failure leaves its group unhandled and counts against the budget                                                                | The next run judges it again, and a group whose replies keep failing cannot spend more than one call per run                                                           |
| The judge's reply returns `fields` as a JSON-encoded string, not as each kind's schema enforced on the output                              | Structured outputs require `additionalProperties: false` on every object, and the `evidence-of` placeholder breaks a kind's schema; memex validates each record anyway |
| The judge sends server-side refusal fallbacks                                                                                              | A refusal is retried on a fallback model within the same call rather than costing the group a run                                                                      |
| The judge's effort is fixed at `medium`, not a config key                                                                                  | No store yet needs another level                                                                                                                                       |
| The judge's credential comes from the SDK's default resolution                                                                             | An `ant auth login` profile serves an interactive machine and `ANTHROPIC_API_KEY` a scheduled one, without a credential store of the package's own                     |
| A Gmail credential is one keychain item holding the OAuth client and the refresh token                                                     | A run then needs only the address that the config names, and the client secret stays out of the store's repository                                                     |
| `auth gmail` uses a loopback redirect with PKCE, not a pasted code                                                                         | Google retired the out-of-band flow, and PKCE binds the code to the process that asked for it                                                                          |
| `auth gmail` stores nothing unless the granted mailbox is the named account                                                                | A consent given with the browser's default account would otherwise store another mailbox's credential under the address                                                |
| A Gmail source is a `sources` entry with `type` and `account`, which each require the other                                                | An entry without `type` keeps its meaning as a start override, and a missing half is reported as itself rather than as a failed alternative                            |
| `run` reads the keychain when a Gmail source first asks for a token                                                                        | A source that `--source` leaves out never opens the keychain, and a keychain failure is that source's failure                                                          |
| An access token is replaced 60 seconds before it expires                                                                                   | A request in flight at expiry still succeeds                                                                                                                           |
| Only a missing or unusable credential, or a refused refresh, advises `auth gmail`                                                          | Authorizing again does not fix a network failure, a rate limit, or a locked keychain                                                                                   |
| `--source` selects from the Gmail sources and the feed's alike, and reads only that source                                                 | A check of the config can run one placeholder feed source without reaching Google or calling the judge                                                                 |
| A Gmail 401 or 403 after a successful refresh does not advise `auth gmail`                                                                 | A 403 can mean a disabled API or a quota, and the message contains Gmail's explanation                                                                                 |
| Triage is a stage of its own between Context and Judge, not a second `Judge`                                                               | A skipped group is not a judgment, and it must not count against `budget`                                                                                              |
| The triage calls decision-tools' client over HTTP                                                                                          | The models run in Python, and memex-ingest stays free of a model runtime                                                                                               |
| A triage failure sends the group to the judge                                                                                              | A stopped server must not skip mail; the report tells a stopped server from a broken one                                                                               |
| `triage.threshold` does not have a default                                                                                                 | A threshold holds for one model and one set of inputs, so each store calibrates its own                                                                                |
| The triage question and the layout of its state are fixed in code, not config keys                                                         | A threshold was calibrated against them, and changing either invalidates it                                                                                            |
| `triage.max-chars` bounds the items' text, keeping the newest items                                                                        | Memory grows with prompt length, and the #1192 spike measured the threshold with this cut                                                                              |
| `triage` requires `kinds`                                                                                                                  | The question asks about the writable kinds, and a run without them writes nothing                                                                                      |
| `triage.model` is reported, not sent to the server                                                                                         | The server's route neither takes nor reports a model, and an audit of a skip needs to know which model scored it                                                       |
| The budget check runs before the triage                                                                                                    | The watermark stops at the oldest unsettled group, so triaging past the budget would not move it                                                                       |
| A skipped group counts as handled                                                                                                          | Otherwise every run would score it again; the report keeps each skip and its score for a later re-judgment                                                             |
| The per-source line of `run` does not count skips; stderr and `--json` do                                                                  | A script that reads the line by position keeps working                                                                                                                 |
| Calibration examples are written by `run --examples`, not by a command of their own                                                        | A group that the judge ignored leaves no trace in the store, so an example can be taken only when the judge runs, and a second loop would duplicate the run's          |
| An examples run does not triage                                                                                                            | A triage would skip the low-scoring groups, which a calibration must see                                                                                               |
| `runIngest` passes each example to a callback as the judge returns                                                                         | An error that ends the run loses its report, and with it the examples of the judge calls already made                                                                  |
| `--verdicts` replays recorded judgments and requires `--examples` and `--dry-run`                                                          | Labels that a judge already produced need not be paid for again, and a replay must not write stale judgments into the store                                            |
| The examples file is merged by id                                                                                                          | Repeated dry runs over the same mail stay valid for `calibrate`, whose ids must be unique, and runs over later mail add to the set                                     |

## Open questions

1. **Judgment provenance.** Should an evidence record state the model and the version of the instructions that judged it, so that a later run can judge older items again?
