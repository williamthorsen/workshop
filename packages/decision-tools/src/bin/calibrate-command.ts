import { readFileSync } from 'node:fs';

import { CliError, type Command, createCli, UsageError, type Writer } from '@williamthorsen/toolbelt.cli/candidate';
import { describeError } from '@williamthorsen/toolbelt.errors';

import { type Calibration, computeCalibration, type ExampleScore } from '../calibration/compute-calibration.ts';
import { type LabelledExample, readExamples } from '../calibration/read-examples.ts';
import { readQuestion, type YesNoQuestion } from '../calibration/read-question.ts';
import { createDecisionClient } from '../client/create-decision-client.ts';
import { readServerStatus } from '../runner/read-server-status.ts';
import { resolveStateDir, resolveStatePaths } from '../runner/state-paths.ts';
import type { RunEffects } from './run.ts';

const { defineCommand } = createCli<RunEffects>();

/** The report that `calibrate` prints: the calibration, with the server that scored it and each example's score. */
export interface CalibrationReport extends Calibration {
  /** The catalogue entry that the running server serves, or null under `--endpoint`. */
  readonly model: string | null;
  readonly endpoint: string;
  readonly scores: readonly ExampleScore[];
}

/** Defines the `calibrate` command. */
export function defineCalibrateCommand(): Command<RunEffects> {
  return defineCommand({
    summary: 'Derive a skip threshold for a yes-no question from labelled examples',
    description: `Ask a yes-no question about each labelled example, one at a time, and report, for each number of tolerated misses from 0 to --misses, the highest threshold at which no more than that many positive examples score strictly below it, the share of examples that score below it, and the 95% upper bound on the miss rate that the count of positive examples supports. The report also states ROC AUC. It needs a running server, whose endpoint and model thor-decide status reports, unless --endpoint names one. The design doc states the question and examples formats: ${FORMATS_URL}`,
    flags: {
      question: {
        type: 'path',
        description: 'The question file: YAML or JSON with type: yes-no and instructions. Required',
        valueHint: 'path',
      },
      examples: {
        type: 'path',
        description: 'The examples file: JSON Lines of { "id", "state", "label" }. Required',
        valueHint: 'path',
      },
      misses: {
        type: 'string',
        description: 'The most positive examples that the threshold may skip',
        valueHint: 'n',
        parse: parseMisses,
        default: 0,
      },
      endpoint: {
        type: 'string',
        description: "Ask this server's /v1/systemone URL rather than the running server's",
        valueHint: 'url',
      },
      json: {
        type: 'boolean',
        description: 'Print the report as JSON, with each example score',
      },
    },
    examples: [
      {
        description: 'Calibrate a triage question, tolerating up to two misses',
        command: '{invocation} --question triage.yaml --examples groups.jsonl --misses 2',
      },
    ],
    run: async ({ context, flags, stderr, stdout }) => {
      const question = readQuestionFile(requirePath('question', flags.question));
      const examples = readExamplesFile(requirePath('examples', flags.examples));
      const target = await resolveTarget(context, flags.endpoint);

      const scores = await scoreExamples(examples, question, target.endpoint, stderr);
      const report: CalibrationReport = { ...computeCalibration(scores, flags.misses), ...target, scores };
      stdout.write(flags.json ? `${JSON.stringify(report, undefined, 2)}\n` : renderCalibrationReport(report));
      return 0;
    },
  });
}

/** Renders the report as text for a person, without the per-example scores. */
export function renderCalibrationReport(report: CalibrationReport): string {
  const lines = [
    `thor-decide calibrate: ${report.model ?? 'an unnamed model'} at ${report.endpoint}`,
    `  ${report.positives} positive and ${report.negatives} negative examples; ROC AUC ${report.auc.toFixed(3)}`,
    ...report.rows.map(
      (row) =>
        `  ${formatCount(row.misses, 'miss', 'misses')}: threshold ${row.threshold.toFixed(4)}, skips ${row.skippedCount} (${formatPercent(row.skippedShare)}), miss rate below ${formatPercent(row.missRateUpperBound)} at ${formatPercent(report.confidence)} confidence`,
    ),
  ];
  const lastRow = report.rows.at(-1);
  if (lastRow !== undefined && report.requestedMisses > lastRow.misses) {
    const stop = formatCount(lastRow.misses, 'miss', 'misses');
    const positives = formatCount(report.positives, 'positive example', 'positive examples');
    lines.push(`  The rows stop at ${stop}, one below the ${positives}.`);
  }
  return `${lines.join('\n')}\n`;
}

// region | Helpers

const FORMATS_URL =
  'https://github.com/williamthorsen/workshop/blob/main/packages/decision-tools/docs/design.md#examples';

/** How many examples pass between progress lines. */
const PROGRESS_INTERVAL = 25;

/** The id under which each request asks the question. */
const QUESTION_ID = 'calibrate';

/** Formats a count with the noun form that agrees with it. */
function formatCount(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/** Formats a share as a percentage with one decimal. */
function formatPercent(share: number): string {
  return `${(share * 100).toFixed(1)}%`;
}

/** Parses `--misses` as a non-negative integer. */
function parseMisses(raw: string): number {
  const value = Number(raw);
  if (raw.trim() === '' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error('--misses must be a non-negative integer');
  }
  return value;
}

/** Reads and validates the examples file. */
function readExamplesFile(filePath: string): LabelledExample[] {
  const result = readExamples(readFlagFile('examples', filePath));
  if (!result.ok) throw new UsageError(`${filePath}: ${result.message}`);
  return result.examples;
}

/** Returns the text of a file that a flag names, or reports why it cannot be read as a usage error. */
function readFlagFile(flag: string, filePath: string): string {
  try {
    return readFileSync(filePath, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      throw new UsageError(`--${flag} ${filePath}: file not found`);
    }
    throw new UsageError(`--${flag} ${filePath}: cannot be read (${describeError(error)})`);
  }
}

/** Reads and validates the question file. */
function readQuestionFile(filePath: string): YesNoQuestion {
  const result = readQuestion(readFlagFile('question', filePath));
  if (!result.ok) throw new UsageError(`${filePath}: ${result.message}`);
  return result.question;
}

/** Returns a required path flag's value, or reports its absence as a usage error. */
function requirePath(flag: string, value: string | undefined): string {
  if (value === undefined) throw new UsageError(`--${flag} is required`);
  return value;
}

/** Returns the endpoint to ask and its model: `--endpoint` with an unknown model, or else the running server's. */
async function resolveTarget(
  context: RunEffects,
  endpointFlag: string | undefined,
): Promise<{ endpoint: string; model: string | null }> {
  if (endpointFlag !== undefined) return { endpoint: endpointFlag, model: null };
  const paths = resolveStatePaths(resolveStateDir(context.env, context.homeDir));
  const status = await readServerStatus(context.buildRunnerEffects(paths));
  if (!status.running || status.endpoint === null) {
    throw new CliError('the server is not running; run thor-decide start, or pass --endpoint');
  }
  return { endpoint: status.endpoint, model: status.model };
}

/** Asks the question about each example in turn, stopping at the first failure, and reports progress on stderr. */
async function scoreExamples(
  examples: readonly LabelledExample[],
  question: YesNoQuestion,
  endpoint: string,
  stderr: Writer,
): Promise<ExampleScore[]> {
  const client = createDecisionClient({ endpoint });
  const scores: ExampleScore[] = [];
  for (const example of examples) {
    const result = await client.ask({ state: example.state, questions: { [QUESTION_ID]: question } });
    if (!result.ok) {
      throw new CliError(`example ${example.id} failed (${result.kind}): ${result.message}`);
    }
    const answer = result.answers[QUESTION_ID];
    if (answer?.type !== 'yes-no') {
      throw new CliError(`example ${example.id}: the server's answer is not a yes-no answer`);
    }
    scores.push({ id: example.id, label: example.label, probability: answer.probability });
    if (scores.length % PROGRESS_INTERVAL === 0 || scores.length === examples.length) {
      stderr.write(`thor-decide calibrate: scored ${scores.length} of ${examples.length} examples\n`);
    }
  }
  return scores;
}

// endregion | Helpers
