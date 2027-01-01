---
name: run-memex-ingest
description: Set up, run, and diagnose ingestion into a memex store with memex-ingest. Writes the store's ingest config from its store.yaml, checks the config without a model call, gets the developer's approval before every run, and maps a run's report and exit to a cause and the next step. Use when asked to set up ingestion for a memex store, to ingest email or another source into one, or to find out why an ingestion run failed or wrote nothing.
user-invocable: true
---

# Run memex-ingest

Set up ingestion for a memex store, run it, and diagnose a run. Every `run` calls the judge, `--dry-run` included, so each one spends model capacity on the developer's account, and a real run also commits to the store and runs its `after-commit` command, such as a push. The skill therefore asks before every `run` and before every write to the store, and does every other step itself.

## Arguments

| Argument | Meaning                                              | Default |
| -------- | ---------------------------------------------------- | ------- |
| store    | A directory inside the store, below its `store.yaml` | The cwd |

## Requirements

`memex-ingest`, from `@williamthorsen/memex-ingest`, on the `PATH`, and `memex`, from `@williamthorsen/memex`. The store must be in a git work tree. The judge needs an Anthropic API credential, as the package README's "Running from the command line" section states.

## Sources of truth

The skill states procedure and judgment. The facts are defined elsewhere; read them there rather than from memory:

- The config keys, and the feed, state, and lock formats: the [design doc's Formats section](https://github.com/williamthorsen/workshop/blob/main/packages/memex-ingest/docs/design.md#formats).
- What a run checks, writes, and commits: the design doc's [Writes](https://github.com/williamthorsen/workshop/blob/main/packages/memex-ingest/docs/design.md#writes), [Context](https://github.com/williamthorsen/workshop/blob/main/packages/memex-ingest/docs/design.md#context), and [Commits](https://github.com/williamthorsen/workshop/blob/main/packages/memex-ingest/docs/design.md#commits) sections.
- The report's fields and the exit codes: `memex-ingest --help`, `memex-ingest run --help`, and `memex-ingest state show --help`.

The design doc describes the `main` branch. Where it and the installed version's `--help` differ, follow `--help`.

## Process

### Preflight

Run `memex-ingest --version`. When the command is not found, stop, and report that memex-ingest is not installed, with the install command from the package README. Find the store's root, the nearest directory at or above the argument that contains `store.yaml`.

### Step 1: Set up

Skip to Step 2 when `ingest/config.yaml` exists and the request is to run or diagnose.

Read `store.yaml`, a sample of the store's records, and what the request says the store should learn from the source. Propose:

- **`kinds`:** Each record type and kind that the source should create or update, with its `actions` and one line of `guidance` for the model. Every type and kind must be one that `store.yaml` declares. Allow `update` on an `entity` kind and never `create`: The run proposes new entities itself. Allow only `create` on a kind whose records are never revised.
- **`evidence`:** The kind of `document`, or another type, that records each item on which a write rests.
- **`budget`:** The most judge calls of one run. A group, such as a thread, costs one call. Propose a small budget for a first run, sized to the items that it should judge.
- **`exclude-senders` and `exclude-labels`:** Senders and labels whose items never reach the model, such as newsletters and promotion categories. The prefilter is the privacy control, so err toward excluding.
- **`sources`:** For a Gmail mailbox, an entry `<id>: { type: gmail, account: <address> }`, with the keys that the design doc's Config table defines. A source that a fetcher supplies needs an entry only to override its `start`.
- **`triage`:** Only when the developer runs a decision-model server and has a threshold calibrated for this store, with the keys that the design doc's Config table defines. Never propose a threshold of your own: A threshold comes from `thor-decide calibrate` over the examples that `memex-ingest run --examples` writes, as the design doc's Triage section states. An examples run calls the judge for every group within the budget, so it needs the developer's approval like any other run, unless `--verdicts` replays judgments already recorded, which calls no model. Place automated-mail labels in `exclude-labels`, which runs first, rather than leaving them to the triage.
- **`start`**, and `context`, `after-commit`, and `judge.model` when the defaults do not fit.

A config that lists `kinds` needs `store.yaml` to declare them and the evidence kind. When it does not, propose the `store.yaml` change too. A type that declares `kinds` makes a record of any other kind an error, per the [`store.yaml` reference](https://github.com/williamthorsen/workshop/blob/main/packages/memex/docs/design.md#storeyaml), so the change also declares every kind that the type's existing records use. Check the change with `memex store check` in a copy of the store outside it, and propose it only once the check reports no error.

Show the config and any `store.yaml` change, and ask before writing either: The store is committed, and often pushed. Write them only on approval, and leave the commit to the developer.

For a Gmail source, run `memex-ingest auth gmail <account>` once per mailbox, adding `--client <path>` the first time; the package README's "Reading Gmail" section states how the mailbox's owner creates the OAuth client. The command opens Google's consent page: Ask the developer only to consent there, and run the command yourself.

Then check the config without a model call: Write a feed whose only line is a source line, `{"source":"<placeholder>","status":"complete"}`, with a placeholder id that the config does not use, to a temporary file outside the store, and run `memex-ingest run --feed <file> --source <placeholder> --dry-run --json` in the store. `--source` keeps the run from reading any configured mailbox, and the feed has no items, so the run judges nothing and needs neither credential. It validates the config and checks its kinds against `store.yaml`, and a dry run leaves the store and its state unchanged. Report `judgeCalls`, which must be 0, and fix each finding before Step 2. The check needs a clean `ingest/state.json`, as any run does.

### Step 2: Run

The `memex-ingest` command reads each Gmail source that the config declares, and each source of a feed, a file or stdin, when `--feed` names one. For a source that a fetcher supplies, obtain a feed: Use the fetcher that the developer names, or write the feed from items that you can read, per the Feed format, and run `memex-ingest state show --json` first, so that the fetcher resumes each source from its cursor. A run without `--feed` reads the Gmail sources alone.

Before a dry run, state the judge calls that it can make. When it reads a Gmail source, the number of groups is unknown until the mailbox is read, so state the config's `budget` as the maximum. Otherwise, state the number of groups in the feed and the `budget`; the run makes at most the smaller of the two. Ask, and run `memex-ingest run [--feed <file>] --dry-run --json` only on approval. Read the report: the records that it would write, its proposals, and its rejections.

Before a real run, ask again, naming the judge calls, the records that the dry run would write, that the run commits each group to the store, and the `after-commit` command, when the config sets one. A real run judges the items again rather than replaying the dry run, so its writes can differ. Run it without `--dry-run` only on approval, and report the report's writes, proposals, rejections, and commits.

An entity proposal names a sender that the store does not know. Offer to create the entity with `memex record create`; the run never creates one.

### Step 3: Diagnose

Read the exit code and the `--json` report, then find the symptom below. Each cause is one that the design doc or `--help` states; confirm it there before acting.

| Symptom                                                                                  | Cause                                                                                                                                                                  | Next step                                                                                                                            |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Exit 1 naming `ingest/config.yaml`                                                       | The config fails its schema, or names a type or kind that `store.yaml` does not declare                                                                                | Fix the key that the finding's path names, then repeat the check of Step 1                                                           |
| Exit 1: the store is not in a git work tree                                              | Commits are the unit of a run, a dry run included                                                                                                                      | Ask whether to put the store under git                                                                                               |
| Exit 1: `ingest/state.json` has uncommitted changes                                      | A run refuses to start rather than spend its budget on work that it cannot commit                                                                                      | Show `git diff ingest/state.json`, and ask whether to commit or discard it                                                           |
| Exit 1: the state's lock is held                                                         | Another run holds `ingest/state.lock`, or one on another host crashed                                                                                                  | Read the holder's `pid`, `host`, and `started-at` from the lock. Wait for a live holder; ask before removing a dead one's lock       |
| A lock refuses every run after a crash                                                   | A crashed run left `ingest/state.lock.reclaim`                                                                                                                         | Confirm that no run is live, then ask before removing it                                                                             |
| Exit 1 from the model's API                                                              | A missing or rejected credential                                                                                                                                       | State the two credential routes from the README; do not look for a key                                                               |
| Exit 2                                                                                   | A usage error, such as a run without `--feed` and without a Gmail source, a feed that names a Gmail source's id, or an unknown `--source`                              | Fix the invocation or the feed as the message states                                                                                 |
| A Gmail source is `unreadable`, and its error names `memex-ingest auth gmail`            | Its credential is missing or unusable, or Google refused its refresh token, such as one revoked or expired                                                             | Run the command that the error names, and ask the developer only to consent in the browser                                           |
| A Gmail source is `unreadable` or `incomplete`, and its error does not name `auth gmail` | A keychain that cannot be reached, a token endpoint or Gmail API that cannot be reached or answers 429 or 5xx, or Gmail refusing the token, such as for a disabled API | Do not authorize again, which does not fix these. Report the error; the next run resumes from the unchanged cursor                   |
| A feed source's status is `unreadable` or `incomplete`                                   | The fetcher could not read the source, or read it only in part; its error is in the report                                                                             | Fix the fetcher; the next run resumes from the unchanged cursor                                                                      |
| A source's status is `unfinished`, or `budgetExhausted` is true                          | The budget ran out, or a group could not be judged                                                                                                                     | Report the groups left; the next run resumes them. Raise `budget` only with approval, because it raises the spend of every later run |
| `judgeFailures` is not empty                                                             | The model's reply was not a valid list of actions                                                                                                                      | Nothing to fix in the store: The group is judged again by the next run. When the same group fails twice, report its items            |
| `triageFailures` is not empty with kind `unreachable`                                    | The decision-model server is not running; each group went to the judge                                                                                                 | Nothing was skipped. Ask before starting the server with `thor-decide start`, which loads a model of many GiB                        |
| `triageSkips` is not empty                                                               | The triage scored those groups below `triage.threshold`, and the run settled them without judging them                                                                 | Nothing to fix. When a skipped group should have led to a record, report its score: The threshold may be too high                    |
| `rejections` is not empty                                                                | An action broke a rule in Writes, or memex refused its record with the findings shown                                                                                  | Adjust the kind's `guidance` or `actions` when the rejections repeat; a single rejection of a hostile item needs nothing             |
| `restorations` is not empty                                                              | The group's files failed memex's validation after its writes, so the run restored them                                                                                 | Read the findings; fix the schema or the guidance that led to them                                                                   |
| `contextOmitted` is above 0                                                              | `context.max-records` cut the context                                                                                                                                  | Raise it only when judgments miss records that the context omitted, because it raises the cost of every call                         |
| Exit 1 after a commit that names the `after-commit` command                              | The command failed, was killed, or ran past its limit; the commit and those before it stay                                                                             | Fix the command's cause, such as a push that was rejected; the next run judges the groups after the commit                           |
| A run writes nothing for new items                                                       | The items are excluded, already have evidence records, or are covered by the watermark                                                                                 | Compare the report's counts of excluded, already recorded, and new items with `state show`                                           |

For one item's judgment, re-run its group alone in a dry run, with approval for its one call: `run --dry-run --item` is not implemented yet. An item that a run has handled is covered by its source's watermark or has an evidence record, so a re-run under the same source judges nothing. Write a feed of the group's items under a source id that `state show` does not list and the config does not use, with item times at or after the config's `start`, and pass that id as `--source`, so that the run reads no configured mailbox. The context then leaves out the evidence records of the original source.
