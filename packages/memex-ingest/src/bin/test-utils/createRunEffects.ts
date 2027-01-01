import fs from 'node:fs/promises';

import { createFakeCommitter } from '../../commit/test-utils/createFakeCommitter.ts';
import { createMemorySecretStore } from '../../test-utils/createMemorySecretStore.ts';
import type { RunEffects } from '../run.ts';
import { writeFileAtomically } from '../writeFileAtomically.ts';

/**
 * Returns effects for a CLI run in `cwd` at a fixed time, holding no live lock, with a judge that returns no actions,
 * an empty in-memory secret store, and no network or loopback listener, and with the given members replaced.
 */
export function createRunEffects(cwd: string, overrides: Partial<RunEffects> = {}): RunEffects {
  return {
    committer: createFakeCommitter(),
    createDecisionClient: (endpoint) => ({
      ask: () =>
        Promise.resolve({ ok: false, kind: 'unreachable', message: `the test effects do not reach ${endpoint}` }),
    }),
    createJudge: () => ({ judge: () => Promise.resolve([]) }),
    createStore: createMemorySecretStore,
    cwd: () => cwd,
    fetch: (url) => Promise.reject(new Error(`the test effects do not reach ${url}`)),
    host: 'here',
    isProcessRunning: () => true,
    listenForRedirect: () => Promise.reject(new Error('the test effects do not listen for a redirect')),
    now: () => new Date('2026-12-02T12:00:00Z'),
    openUrl: () => {},
    pid: 1,
    readFile: (file) => fs.readFile(file, 'utf8'),
    readStdin: () => Promise.resolve(''),
    resolveVersion: () => '1.2.3',
    writeFile: (file, text) => writeFileAtomically(file, text, 1),
    ...overrides,
  };
}
