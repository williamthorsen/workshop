<!-- readme-type: library -->

# @williamthorsen/decision-tools

Asks a local decision model yes-no, choice, and score questions about a state and returns probabilities, without generated text. It also runs the model's server on the machine with its memory bounded, and derives a consumer's threshold from labelled examples.

```ts
import { createDecisionClient } from '@williamthorsen/decision-tools';

const client = createDecisionClient({ endpoint: 'http://127.0.0.1:8765/v1/systemone' });
const result = await client.ask({
  state: emailText,
  questions: { act: { type: 'yes-no', instructions: 'Does this need a reply?' } },
});
if (result.ok) console.log(result.answers.act); // { type: 'yes-no', probability: 0.04 }
```

`ask` never throws. A failed request resolves to `{ ok: false, kind, message }`, where `kind` is `unreachable` when the server is not running, `refused` when it rejects the request, such as a state above its length limit, and `malformed` when its answer does not match the question. A consumer falls back on any failure, such as by sending the item to a generative model instead.

<!-- section:release-notes --><!-- /section:release-notes -->

## Installation

```bash
pnpm add @williamthorsen/decision-tools
```

Node 24.16 or later is required.

## Running the server

The package's `thor-decide` command runs the model's server on macOS on Apple Silicon and needs [uv](https://docs.astral.sh/uv/).

```bash
thor-decide start    # downloads about 15 GB on the first run
thor-decide status   # prints the endpoint and the memory footprint
thor-decide stop
```

A watchdog stops the server when its memory exceeds the configured ceiling, after which the client reports `unreachable`. `~/.config/decision-tools/config.yaml` sets the model, the port, and the memory limits; the [design](docs/design.md#config) lists its keys and the [memory bounds](docs/design.md#memory-bounds).

The default model, OpenJev, has weights under CC BY-NC 4.0. The package does not ship them; the runner downloads them from Hugging Face.

## Calibrating a threshold

A threshold holds for one question on one set of inputs, so a consumer derives its own from examples labelled by whether it must act on each:

```bash
thor-decide calibrate --question triage.yaml --examples groups.jsonl --misses 2
```

The report states, for each number of tolerated misses, the threshold, the share of examples that it skips, and the 95% upper bound on the miss rate that the count of positive examples supports; `--json` adds each example's score. The design doc states the [report](docs/design.md#calibration), the [examples format](docs/design.md#examples), and the [question format](docs/design.md#question).
