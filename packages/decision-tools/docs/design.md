# decision-tools: design

Status: The client, the runner's `start`, `stop`, and `status`, and `calibrate` are implemented. The open questions at the end are the ones on which a decision is still needed.

## Purpose

decision-tools asks a local decision model questions about a state and returns probabilities, without generated text. It runs the model's server on the machine with its memory bounded, gives a consumer a typed client, and derives a consumer's threshold from labelled examples. The triage stage of [memex-ingest](../../memex-ingest/docs/design.md) is the first consumer, and the first version covers what that stage needs. A second consumer decides what comes after it.

## Non-goals

- **Not a text generator.** A decision model answers questions with probabilities. Extracting a title, a date, or a name stays with a generative model.
- **Not a client of a hosted service.** The server runs on the same machine as the consumer.
- **Not a trainer.** The package does not train or fine-tune a model.
- **Does not ship a model.** The runner downloads a model's weights and its vendor's server code at run time. The package neither contains nor vendors them.
- **Does not choose a consumer's threshold.** A threshold holds for one question on one set of inputs, so each consumer calibrates and configures its own.
- **Not PyTorch on the Apple GPU, in the first version.** The #1192 spike found that PyTorch's MPS backend accumulates memory across requests until the process ends, which a long-lived server cannot bound.
- **Not a launchd agent, in the first version.** The runner starts and stops the server. An agent through [launchd-agent](../../launchd-agent) waits for a consumer that needs the server running at all times.

## Terms

- **Decision model:** A model that takes a state and named questions and returns, for each question, a probability distribution over its answers.
- **State:** The text about which the questions are asked, such as a group of emails with the writable kinds of a store.
- **Question:** A `yes-no`, a `choice` among named options, or a `score` along ordered levels, each with instructions.
- **Threshold:** The probability of yes below which a consumer acts on a confident "no", such as skipping an item.
- **Catalogue entry:** A model that the runner knows how to download and serve, with its pinned revisions and its licence.

## Structure

### Request and response

A request contains one state and one or more questions, keyed by an id that the consumer chooses:

```ts
type DecisionRequest = {
  state: string;
  questions: Record<string, Question>;
};

type Question =
  | { type: 'yes-no'; instructions: string }
  | { type: 'choice'; instructions: string; options: Record<string, string> } // option name to its description
  | { type: 'score'; instructions: string; levels: string[] }; // ordered, lowest first, at least two
```

The answers contain one entry per question id:

```ts
type Answer =
  | { type: 'yes-no'; probability: number } // the probability of yes
  | { type: 'choice'; choice: string; probabilities: Record<string, number>; confidence: number }
  | { type: 'score'; score: number; probabilities: Record<string, number>; confidence: number }; // score: the expected level index
```

On the wire, the client posts the request to `/v1/systemone` in the shape that every model that #1192 measured accepts. It sends `yes-no` as `noul`, `options` as a `criteria` object, and `levels` as a `criteria` array. The public types use plain names, because the wire names belong to the model's vendor.

### Client

`createDecisionClient({ endpoint, timeoutMs? })` returns a client whose `ask(request)` resolves to one of the following results:

```ts
type DecisionResult =
  | { ok: true; answers: Record<string, Answer> }
  | { ok: false; kind: 'unreachable' | 'refused' | 'malformed'; message: string };
```

- `unreachable`: The connection failed or timed out, such as when the server is not running.
- `refused`: The server answered with an error status, including its refusal of an over-long state.
- `malformed`: The body does not contain an answer of the expected type for each question.

`ask` does not throw for any of these. A consumer falls back on any `ok: false`. memex-ingest sends the group to its judge, for example, rather than skip it. The kinds stay distinct, so that a consumer's report can tell a stopped server from a broken one.

### Runner

The runner starts the configured catalogue entry's server on `127.0.0.1`, at the configured port. The server runs under `uv run --with <pinned packages>`, in the same way that [image-tools](../../image-tools) runs its worker, so the repository does not need a Python toolchain.

`start` first downloads the entry's weights and server code with `hf download` at the entry's pinned revisions into the Hugging Face cache, whose location `HF_HOME` sets, and checks the server code's SHA-256 digests. A model that another tool already cached is not downloaded again. The download comes before the readiness timeout, because a first download of about 15 GB takes longer than any fixed timeout.

`start` then spawns a detached supervisor, which spawns the server as the leader of its own process group and runs the watchdog. The supervisor records the server in `server.json` and writes the server's output to `server.log`, which each start truncates, both under `$XDG_STATE_HOME/decision-tools/` or `~/.local/state/decision-tools/`. When the server stops, the supervisor records why: the watchdog stopped it, it exited on its own, or `stop` stopped it. A record whose supervisor is gone without a reason reads as `lost`, as does one written before the machine last booted, so that `stop` never signals a process that reuses the recorded PID.

The server is [`worker/serve.py`](../worker/serve.py), which applies the in-process and at-the-door bounds and then runs the vendor's server code unmodified.

### Memory bounds

The machine that runs the model also runs other work, so memory is bounded in three layers:

1. **In the process:** The server sets MLX's cache limit to `cache-limit-gib` and its memory limit to `memory-ceiling-gib`. Without a cache limit, MLX keeps a buffer for every prompt length that it has seen. In #1192, the model grew from about 18 GiB to above 42 GiB within 20 requests without a cache limit, and stayed at about 17 GiB with a limit of 2 GiB.
2. **Outside the process:** The supervisor's watchdog samples the physical footprint of the server's process group with macOS's `footprint`, in which unified-memory GPU buffers count, and stops the group when the footprint exceeds `memory-ceiling-gib`. A consumer then receives `unreachable` and falls back.
3. **At the door:** The server refuses a state longer than `max-state-chars`, because memory grows with prompt length. The client reports the refusal as `refused`. A consumer trims its state to fit, as memex-ingest does by keeping the newest part of a group.

### Models

The runner serves one catalogue entry at a time. The first version has one entry:

| Id                 | Model                   | Runtime | Weights licence                                               | Server code licence |
| ------------------ | ----------------------- | ------- | ------------------------------------------------------------- | ------------------- |
| `openjev-mlx-4bit` | OpenJev, 27B, MLX 4-bit | MLX     | CC BY-NC 4.0; a commercial licence from the vendor on request | Apache-2.0          |

In #1192, this entry separated the groups that the Claude judge acted on from the rest better than the other candidates did. The noncommercial licence restricts who may use the entry, which is why it is the first open question.

[`src/catalogue/catalogue.ts`](../src/catalogue/catalogue.ts) declares each entry's pins: the revisions of the weights and the server code, the server code's digests, the Python version and packages, and the server's environment. The model card of the entry's weights states the vendor's launch command, from which the packages and the environment come.

### Calibration

`calibrate` asks one `yes-no` question about each labelled example through the client, one example at a time, and stops with exit 1 at the first example that the client does not answer, because a threshold computed from a subset of the examples is not the threshold for the set. It asks the running server, whose endpoint and model `thor-decide status` reports, or the server that `--endpoint` names, whose model it reports as unknown. It then reports:

- the model, the endpoint, and the counts of positive and negative examples;
- how well the scores separate the classes, as ROC AUC, in which a tie counts half;
- one row for each number of tolerated misses `k` from 0 to `--misses`, stopping at one below the count of positive examples `n`. A row states the threshold, which is the (k+1)-th lowest positive score: the highest threshold at which no more than `k` positive examples score strictly below it, because a consumer such as memex-ingest skips an item that scores strictly below its threshold. It states the count and share of examples of either class that score below the threshold, and the one-sided 95% Clopper–Pearson upper bound on the miss rate after `k` misses in `n` positive examples. At zero misses, that bound is `1 - 0.05^(1/n)`, which is about 17% at 16 positive examples.

The bound is in the report because a threshold resting on few positive examples can miss far more often than the examples show. Under `--json`, the report also contains each example's `id`, `label`, and `probability`, so that a threshold can be audited or recomputed without asking the model again.

## Formats

### Config

`~/.config/decision-tools/config.yaml` configures the runner on one machine. A missing file means that every key takes its default.

| Key                  | Required | Value                                                                                                  |
| -------------------- | -------- | ------------------------------------------------------------------------------------------------------ |
| `model`              | no       | The catalogue entry that the runner serves, default `openjev-mlx-4bit`                                 |
| `port`               | no       | The loopback port of the server, default `8765`                                                        |
| `memory-ceiling-gib` | no       | The physical footprint above which the watchdog stops the server, and MLX's memory limit, default `24` |
| `cache-limit-gib`    | no       | MLX's cache limit, default `2`                                                                         |
| `max-state-chars`    | no       | The longest state that the server accepts, default `12000`                                             |

Every other key is rejected. The config does not contain a threshold or an endpoint: A consumer passes the endpoint to the client and keeps its threshold in its own config.

### Examples

`calibrate` reads JSON Lines, one example per line: `{ "id": string, "state": string, "label": boolean }`. `label` is `true` for an example on which the consumer must act, such as a group that the Claude judge acted on. Blank lines are ignored, ids are unique, and the file contains at least one example of each label.

### Question

`calibrate` reads its question from YAML or JSON with two keys, `type: yes-no` and `instructions`, the `yes-no` question of [Request and response](#request-and-response). A consumer asks the same question that it asks in production, because a threshold holds for one question.

## CLI

The binary is `thor-decide`.

- `start [--config <path>]`: Downloads the entry, starts its server in the background, and returns once it answers, or exits 1 when it does not answer within the readiness timeout. It exits 0 without starting a second server when one is already running. `--config` reads another config file, which must exist.
- `stop`: Stops the running server with SIGTERM, and with SIGKILL after a grace period. It exits 0 when no server is running.
- `status [--json]`: Reports whether the server is running, with its model, its endpoint, and its physical footprint, or why it last stopped. It exits 0 either way.
- `calibrate --question <path> --examples <path> [--misses <n>] [--endpoint <url>] [--json]`: Reports the threshold for a `yes-no` question, as [Calibration](#calibration) states. It exits 1 when the server is not running and `--endpoint` is absent, or when the client does not answer an example. A question file that does not match [Question](#question), an examples file that does not match [Examples](#examples), or a `--misses` that is not a non-negative integer makes it exit 2.

## Decisions

| Decision                                                                                                                           | Reason                                                                                                               |
| ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| The request is a state and named questions, answered with probabilities                                                            | Every model that #1192 measured accepts this request, so a consumer does not depend on any one model                 |
| Public question types are `yes-no`, `choice` with `options`, and `score` with `levels`, and the client maps them to the wire names | The wire names are the vendor's, and a consumer should not need to learn them                                        |
| The client returns a result rather than throwing, with `unreachable` distinct                                                      | A consumer must fall back when the server is down, and a report must tell a stopped server from a broken one         |
| The server runs through `uv run --with <pinned packages>`                                                                          | The repository does not need a Python toolchain, as with image-tools                                                 |
| The runner downloads weights and server code at pinned revisions                                                                   | The package does not redistribute a model under a licence that it cannot grant, and a pin keeps a start reproducible |
| Memory is bounded in the process, by a watchdog, and at the door                                                                   | MLX's cache grows with each new prompt length, and the machine runs other work, so no single bound is enough         |
| MLX only in the first version                                                                                                      | PyTorch on the Apple GPU accumulates memory across requests until the process ends                                   |
| The runner starts and stops a detached server; no launchd agent yet                                                                | memex-ingest runs on demand, and an agent waits for a consumer that needs the server at all times                    |
| Calibration reports the bound on the miss rate                                                                                     | A threshold resting on 16 positive examples, as in #1192, has a 95% upper bound of about 17% on its miss rate        |
| One config per machine, without thresholds                                                                                         | The server's memory depends on the machine, and a threshold depends on the consumer's question                       |

## Open questions

1. **OpenJev's licence.** Does the vendor treat filtering a corporation's own records as noncommercial use? If not, which entry replaces OpenJev as the default?
2. **A second catalogue entry.** Clef-flash is the fallback that #1192 recommends, but only on a runtime other than PyTorch on the Apple GPU. Does an MLX build of it keep its accuracy?
