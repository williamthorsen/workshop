import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { CATALOGUE } from '../../catalogue/catalogue.ts';
import { createDecisionClient } from '../../client/create-decision-client.ts';
import { buildRunnerEffects } from '../../runner/node-effects.ts';
import { run, type RunEffects } from '../run.ts';
import { captureStreams } from '../test-utils/capture-streams.ts';
import { createFakeMachine, type FakeMachine, findFreePort } from '../test-utils/create-fake-machine.ts';

const WRAPPER_ENTRY = path.join(import.meta.dirname, '../../../bin/thor-decide.js');
const SOURCE_ENTRY = path.join(import.meta.dirname, '../thor-decide.ts');
const question = { act: { type: 'yes-no', instructions: 'Act?' } } as const;

describe('thor-decide, against a fake uv and footprint', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it(
    'starts the server, answers through the client, reports its status, and stops it',
    { timeout: 60_000 },
    async () => {
      const { machine, effects, configPath } = await prepare();

      const started = await runCommand(['start', '--config', configPath], effects);
      expect(started).toMatchObject({
        code: 0,
        out: expect.stringMatching(/answers at http:\/\/127\.0\.0\.1:\d+\/v1\/systemone/),
      });

      const status = await readStatus(effects);
      expect(status).toMatchObject({ running: true, model: 'openjev-mlx-4bit', footprintBytes: 100 * 2 ** 20 });

      const client = createDecisionClient({ endpoint: String(status['endpoint']) });
      await expect(client.ask({ state: 'state', questions: question })).resolves.toStrictEqual({
        ok: true,
        answers: { act: { type: 'yes-no', probability: 0.25 } },
      });

      await expect(runCommand(['start', '--config', configPath], effects)).resolves.toMatchObject({
        code: 0,
        out: expect.stringMatching(/already running/),
      });

      await expect(runCommand(['stop'], effects)).resolves.toMatchObject({
        code: 0,
        out: 'thor-decide stop: stopped the server\n',
      });
      await expect(readStatus(effects)).resolves.toMatchObject({ running: false, lastStop: { reason: 'stopped' } });
      await expect(client.ask({ state: 'state', questions: question })).resolves.toMatchObject({
        ok: false,
        kind: 'unreachable',
      });
      expect(readFileSync(machine.tree.resolve('state/decision-tools/server.log'), 'utf8')).toMatch(
        /fake server on \d+/,
      );
    },
  );

  it('stops a server whose footprint exceeds the memory ceiling', { timeout: 60_000 }, async () => {
    const { machine, effects, configPath } = await prepare();
    expect((await runCommand(['start', '--config', configPath], effects)).code).toBe(0);

    machine.setFootprint(2 * 2 ** 30);

    await expect
      .poll(async () => (await readStatus(effects))['running'], { timeout: 20_000, interval: 250 })
      .toBe(false);
    await expect(readStatus(effects)).resolves.toMatchObject({
      lastStop: { reason: 'memory-ceiling', footprintBytes: 2 * 2 ** 30 },
    });
  });
});

describe('bin/thor-decide.js', () => {
  it('prints the help through the source entry point', () => {
    const { status, stdout } = spawnSync(process.execPath, [SOURCE_ENTRY, '--help'], { encoding: 'utf8' });

    expect(status).toBe(0);
    expect(stdout).toMatch(/Start, stop, and report the local decision-model server/);
  });

  it('reports an absent build and names the command that produces it', () => {
    // A copy of the wrapper outside the package has no dist/ beside it, whether or not the package is built
    using tree = createTempTree({ 'bin/thor-decide.js': readFileSync(WRAPPER_ENTRY, 'utf8') });
    const { status, stderr } = spawnSync(process.execPath, [tree.resolve('bin/thor-decide.js')], { encoding: 'utf8' });

    expect(status).toBe(1);
    expect(stderr).toMatch(/build output not found/);
    expect(stderr).toMatch(/nmr build/);
  });
});

// region | Helpers

/** Creates a fake machine, routes this process's environment to it, and writes a config with a small ceiling. */
async function prepare(): Promise<{ machine: FakeMachine; effects: RunEffects; configPath: string }> {
  const base = CATALOGUE['openjev-mlx-4bit'];
  if (base === undefined) throw new Error('The catalogue lacks openjev-mlx-4bit.');
  const machine = createFakeMachine(base);
  for (const [key, value] of Object.entries(machine.env)) vi.stubEnv(key, value);
  // The supervisor inherits this process's environment; a test runner's loader would follow it into the child
  vi.stubEnv('NODE_OPTIONS', '');

  const configPath = machine.tree.resolve('ceiling.yaml');
  const port = await findFreePort();
  writeFileSync(configPath, `port: ${port}\nmemory-ceiling-gib: 1\ncache-limit-gib: 0.5\n`);

  const effects: RunEffects = {
    arch: 'arm64',
    catalogue: { [base.id]: machine.entry },
    cwd: machine.tree.resolve('.'),
    env: machine.env,
    homeDir: machine.tree.resolve('home'),
    platform: 'darwin',
    buildRunnerEffects,
    resolveVersion: () => '0.0.0',
  };
  onTestFinished(async () => {
    await run(['stop'], effects, captureStreams());
    machine[Symbol.dispose]();
  });
  return { machine, effects, configPath };
}

/** Returns the parsed `status --json` output. */
async function readStatus(effects: RunEffects): Promise<Record<string, unknown>> {
  const { out } = await runCommand(['status', '--json'], effects);
  const parsed: unknown = JSON.parse(out);
  if (typeof parsed !== 'object' || parsed === null) throw new Error(`status printed ${out}`);
  return Object.fromEntries(Object.entries(parsed));
}

/** Runs one command and returns its exit code and output. */
async function runCommand(args: string[], effects: RunEffects): Promise<{ code: number; out: string; err: string }> {
  const streams = captureStreams();
  const code = await run(args, effects, streams);
  return { code, out: streams.out(), err: streams.err() };
}

// endregion | Helpers
