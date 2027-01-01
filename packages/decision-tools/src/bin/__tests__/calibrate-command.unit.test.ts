import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { isRecord } from '@williamthorsen/toolbelt.objects';
import { describe, expect, it, onTestFinished } from 'vitest';

import { missRateUpperBound } from '../../calibration/miss-rate-bound.ts';
import { CATALOGUE } from '../../catalogue/catalogue.ts';
import { type FakeReply, serveFakeSystemone } from '../../client/test-utils/serve-fake-systemone.ts';
import type { StatusEffects } from '../../runner/read-server-status.ts';
import type { ServerState } from '../../runner/server-state.ts';
import type { StartEffects } from '../../runner/start-server.ts';
import { type CalibrationReport, renderCalibrationReport } from '../calibrate-command.ts';
import { run, type RunEffects } from '../run.ts';
import { captureStreams } from '../test-utils/capture-streams.ts';

const QUESTION = 'type: yes-no\ninstructions: Should the judge read this?\n';

/** Each example's state is the probability of yes that the fake server answers for it. */
const EXAMPLES = [
  { id: 'p1', state: '0.3', label: true },
  { id: 'p2', state: '0.1', label: true },
  { id: 'p3', state: '0.6', label: true },
  { id: 'n1', state: '0.01', label: false },
  { id: 'n2', state: '0.2', label: false },
  { id: 'n3', state: '0.05', label: false },
];

describe('calibrate', () => {
  it('reports the thresholds as JSON, with each example score, against the running server', async () => {
    await using server = await serveFakeSystemone(answerWithState);
    const dir = writeInputs();
    const streams = captureStreams();

    const code = await run(
      ['calibrate', '--question', 'question.yaml', '--examples', 'examples.jsonl', '--misses', '1', '--json'],
      buildEffects({ cwd: dir, state: runningAt(server.endpoint) }),
      streams,
    );

    expect(code).toBe(0);
    const report: unknown = JSON.parse(streams.out());
    expect(report).toStrictEqual({
      positives: 3,
      negatives: 3,
      auc: 8 / 9,
      confidence: 0.95,
      requestedMisses: 1,
      rows: [
        {
          misses: 0,
          threshold: 0.1,
          skippedCount: 2,
          skippedShare: 2 / 6,
          missRateUpperBound: missRateUpperBound(0, 3, 0.95),
        },
        {
          misses: 1,
          threshold: 0.3,
          skippedCount: 4,
          skippedShare: 4 / 6,
          missRateUpperBound: missRateUpperBound(1, 3, 0.95),
        },
      ],
      model: 'openjev-mlx-4bit',
      endpoint: server.endpoint,
      scores: EXAMPLES.map(({ id, label, state }) => ({ id, label, probability: Number(state) })),
    });
    expect(server.requests).toHaveLength(EXAMPLES.length);
    expect(server.requests[0]).toStrictEqual({
      state: '0.3',
      questions: { calibrate: { type: 'noul', instructions: 'Should the judge read this?' } },
    });
    expect(streams.err()).toBe('thor-decide calibrate: scored 6 of 6 examples\n');
  });

  it('reports the thresholds as text against the server that --endpoint names, whose model is unknown', async () => {
    await using server = await serveFakeSystemone(answerWithState);
    const dir = writeInputs();
    const streams = captureStreams();

    const code = await run(
      [
        'calibrate',
        '--question',
        'question.yaml',
        '--examples',
        'examples.jsonl',
        '--misses',
        '4',
        '--endpoint',
        server.endpoint,
      ],
      buildEffects({ cwd: dir }),
      streams,
    );

    expect(code).toBe(0);
    expect(streams.out()).toBe(
      [
        `thor-decide calibrate: an unnamed model at ${server.endpoint}`,
        '  3 positive and 3 negative examples; ROC AUC 0.889',
        '  0 misses: threshold 0.1000, skips 2 (33.3%), miss rate below 63.2% at 95.0% confidence',
        '  1 miss: threshold 0.3000, skips 4 (66.7%), miss rate below 86.5% at 95.0% confidence',
        '  2 misses: threshold 0.6000, skips 5 (83.3%), miss rate below 98.3% at 95.0% confidence',
        '  The rows stop at 2 misses, one below the 3 positive examples.',
        '',
      ].join('\n'),
    );
  });

  it('stops at the first example that the server refuses, naming it', async () => {
    await using server = await serveFakeSystemone((body) =>
      readState(body) === '0.1'
        ? { status: 413, body: { error: { code: 413, message: 'the state exceeds the limit' } } }
        : answerWithState(body),
    );
    const dir = writeInputs();
    const streams = captureStreams();

    const code = await run(
      ['calibrate', '--question', 'question.yaml', '--examples', 'examples.jsonl', '--json'],
      buildEffects({ cwd: dir, state: runningAt(server.endpoint) }),
      streams,
    );

    expect(code).toBe(1);
    expect(streams.out()).toBe('');
    expect(streams.err()).toMatch(/example p2 failed \(refused\): the state exceeds the limit/);
    expect(server.requests).toHaveLength(2);
  });

  it('refuses to run when the server is not running and --endpoint is absent', async () => {
    const dir = writeInputs();
    const streams = captureStreams();

    const code = await run(
      ['calibrate', '--question', 'question.yaml', '--examples', 'examples.jsonl'],
      buildEffects({ cwd: dir, state: runningAt('http://127.0.0.1:1/v1/systemone'), alive: false }),
      streams,
    );

    expect(code).toBe(1);
    expect(streams.err()).toMatch(/the server is not running; run thor-decide start, or pass --endpoint/);
  });

  it.each([
    ['a missing --question', ['--examples', 'examples.jsonl'], /--question is required/],
    [
      'a question file that does not exist',
      ['--question', 'nope.yaml', '--examples', 'examples.jsonl'],
      /nope\.yaml: file not found/,
    ],
    [
      'a question that is not yes-no',
      ['--question', 'choice.yaml', '--examples', 'examples.jsonl'],
      /type must be yes-no/,
    ],
    [
      'an examples file with one class',
      ['--question', 'question.yaml', '--examples', 'positives.jsonl'],
      /label is false/,
    ],
    [
      'a negative --misses',
      ['--question', 'question.yaml', '--examples', 'examples.jsonl', '--misses=-1'],
      /non-negative integer/,
    ],
    [
      'a fractional --misses',
      ['--question', 'question.yaml', '--examples', 'examples.jsonl', '--misses', '1.5'],
      /non-negative integer/,
    ],
  ])('reports %s as a usage error', async (_name, args, message) => {
    const dir = writeInputs();
    const streams = captureStreams();

    const code = await run(['calibrate', ...args], buildEffects({ cwd: dir }), streams);

    expect(code).toBe(2);
    expect(streams.err()).toMatch(message);
  });

  it('prints its help with the formats pointer and an example', async () => {
    const streams = captureStreams();

    const code = await run(['calibrate', '--help'], buildEffects({ cwd: makeTempDir() }), streams);

    expect(code).toBe(0);
    expect(streams.out()).toMatch(/--misses/);
    expect(streams.out()).toMatch(/docs\/design\.md#examples/);
    expect(streams.out()).toMatch(/--question triage\.yaml --examples groups\.jsonl --misses 2/);
  });
});

describe(renderCalibrationReport, () => {
  it('agrees in number when the rows stop at one miss', () => {
    const report: CalibrationReport = {
      positives: 2,
      negatives: 1,
      auc: 1,
      confidence: 0.95,
      requestedMisses: 3,
      rows: [
        { misses: 0, threshold: 0.2, skippedCount: 1, skippedShare: 1 / 3, missRateUpperBound: 0.5 },
        { misses: 1, threshold: 0.4, skippedCount: 2, skippedShare: 2 / 3, missRateUpperBound: 0.9 },
      ],
      model: null,
      endpoint: 'http://127.0.0.1:1/v1/systemone',
      scores: [],
    };

    expect(renderCalibrationReport(report)).toMatch(/The rows stop at 1 miss, one below the 2 positive examples\.\n$/);
  });
});

// region | Helpers

/** Answers a yes-no request with the probability that its state spells. */
function answerWithState(body: unknown): FakeReply {
  return { status: 200, body: { id: 'x', answers: { calibrate: { type: 'noul', noul: Number(readState(body)) } } } };
}

/** Returns effects whose runner reports the given server state. */
function buildEffects(options: { alive?: boolean; cwd: string; state?: ServerState }): RunEffects {
  const runner: StartEffects & StatusEffects = {
    readState: () => options.state,
    writeState: () => {},
    isAlive: () => options.alive ?? true,
    bootTime: () => new Date(Date.UTC(2026, 11, 31)),
    signal: () => {},
    now: () => new Date(Date.UTC(2027, 0, 1)),
    sleep: () => Promise.resolve(),
    download: () => Promise.resolve({ ok: true, modelDir: '/hf/model', helperDir: '/hf/helper' }),
    spawnSupervisor: () => 50,
    probe: () => Promise.resolve(true),
    workerPath: '/pkg/worker/serve.py',
    sampleFootprint: () => Promise.resolve(undefined),
  };
  return {
    arch: 'arm64',
    catalogue: CATALOGUE,
    cwd: options.cwd,
    env: { XDG_CONFIG_HOME: makeTempDir(), XDG_STATE_HOME: makeTempDir() },
    homeDir: '/nonexistent-home',
    platform: 'darwin',
    buildRunnerEffects: () => runner,
    resolveVersion: () => '0.0.0',
  };
}

/** Creates a directory that the test removes when it finishes. */
function makeTempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'calibrate-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Returns the state of a request body. */
function readState(body: unknown): string {
  if (!isRecord(body) || typeof body['state'] !== 'string') throw new Error('The request does not have a state.');
  return body['state'];
}

/** Returns the state of a running server at `endpoint`. */
function runningAt(endpoint: string): ServerState {
  return {
    supervisorPid: 50,
    serverPgid: 100,
    model: 'openjev-mlx-4bit',
    port: 8765,
    endpoint,
    startedAt: '2027-01-01T00:00:00.000Z',
    state: 'running',
  };
}

/** Writes the question and examples files, and two invalid variants, to a new directory. */
function writeInputs(): string {
  const dir = makeTempDir();
  writeFileSync(path.join(dir, 'question.yaml'), QUESTION);
  writeFileSync(path.join(dir, 'choice.yaml'), 'type: choice\ninstructions: Which?\n');
  writeFileSync(path.join(dir, 'examples.jsonl'), EXAMPLES.map((example) => JSON.stringify(example)).join('\n'));
  writeFileSync(path.join(dir, 'positives.jsonl'), JSON.stringify(EXAMPLES[0]));
  return dir;
}

// endregion | Helpers
