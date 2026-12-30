import fs from 'node:fs/promises';

import { createFakeCommitter } from '../../commit/test-utils/createFakeCommitter.ts';
import type { RunEffects } from '../run.ts';

/**
 * Returns effects for a CLI run in `cwd` at a fixed time, holding no live lock, with a judge that returns no actions,
 * and with the given members replaced.
 */
export function createRunEffects(cwd: string, overrides: Partial<RunEffects> = {}): RunEffects {
  return {
    committer: createFakeCommitter(),
    createJudge: () => ({ judge: () => Promise.resolve([]) }),
    cwd: () => cwd,
    host: 'here',
    isProcessRunning: () => true,
    now: () => new Date('2026-12-02T12:00:00Z'),
    pid: 1,
    readFile: (file) => fs.readFile(file, 'utf8'),
    readStdin: () => Promise.resolve(''),
    resolveVersion: () => '1.2.3',
    ...overrides,
  };
}
