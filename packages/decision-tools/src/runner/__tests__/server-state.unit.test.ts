import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it, onTestFinished } from 'vitest';

import { readServerState, type ServerState, writeServerState } from '../server-state.ts';

const state: ServerState = {
  supervisorPid: 50,
  serverPgid: 100,
  model: 'openjev-mlx-4bit',
  port: 8765,
  endpoint: 'http://127.0.0.1:8765/v1/systemone',
  startedAt: '2027-01-01T00:00:00.000Z',
  state: 'stopped',
  stop: { reason: 'exited', exitCode: 1, at: '2027-01-01T00:01:00.000Z' },
};

describe(readServerState, () => {
  it('reads back what writeServerState wrote, creating the directory', () => {
    const stateFile = path.join(makeTempDir(), 'nested', 'server.json');

    writeServerState(stateFile, state);

    expect(readServerState(stateFile)).toStrictEqual(state);
  });

  it('returns undefined for a missing file, a non-JSON file, and a record of another shape', () => {
    const dir = makeTempDir();
    writeFileSync(path.join(dir, 'text.json'), 'not json');
    writeFileSync(path.join(dir, 'other.json'), JSON.stringify({ ...state, stop: { reason: 'unknown', at: 'x' } }));

    expect(readServerState(path.join(dir, 'missing.json'))).toBeUndefined();
    expect(readServerState(path.join(dir, 'text.json'))).toBeUndefined();
    expect(readServerState(path.join(dir, 'other.json'))).toBeUndefined();
  });
});

// region | Helpers

/** Creates a temporary directory that is removed when the test finishes. */
function makeTempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'server-state-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// endregion | Helpers
