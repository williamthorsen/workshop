import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

import { afterEach, describe, expect, it } from 'vitest';

import { installFakeConsumerClis } from '../../test-utils/installFakeConsumerClis.ts';
import { runConsumerCli } from '../runConsumerCli.ts';

const SECRET = 'SENTINEL-7f3a';
const ORIGINAL_ENV = { ...process.env };

describe(runConsumerCli, () => {
  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  it('passes the value on stdin and in none of the arguments', () => {
    using clis = installFakeConsumerClis();
    useFakes(clis.binDir, clis.env);

    const result = runConsumerCli('gh', ['secret', 'set', 'TOKEN', '--repo', 'owner/repo'], { stdin: SECRET });

    expect(result).toStrictEqual({ kind: 'ran', status: 0, stderr: '', stdout: '' });
    expect(clis.readCalls()).toStrictEqual([
      { args: ['secret', 'set', 'TOKEN', '--repo', 'owner/repo'], program: 'gh', stdin: SECRET },
    ]);
  });

  it('returns the exit status and the output of a program that fails', () => {
    using clis = installFakeConsumerClis({ failingCommand: 'gh secret set' });
    useFakes(clis.binDir, clis.env);

    expect(runConsumerCli('gh', ['secret', 'set', 'TOKEN'], { stdin: SECRET })).toStrictEqual({
      kind: 'ran',
      status: 1,
      stderr: 'HTTP 403: Resource not accessible by integration\n',
      stdout: '',
    });
  });

  it('reports a program that is not on PATH as missing', () => {
    using clis = installFakeConsumerClis();
    useFakes(clis.tree.resolve('empty-bin'), clis.env);

    expect(runConsumerCli('vercel', ['env', 'ls'])).toStrictEqual({ kind: 'missing' });
  });

  it('ends a program that runs past its timeout and reports the timeout', () => {
    const binDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slow-vercel-'));
    try {
      fs.writeFileSync(path.join(binDir, 'vercel'), '#!/bin/sh\nexec /bin/sleep 5\n', { mode: 0o755 });
      useFakes(binDir, {});

      expect(runConsumerCli('vercel', ['redeploy'], { timeoutMilliseconds: 200 })).toStrictEqual({
        kind: 'failed',
        detail: 'did not finish within 1 s',
      });
    } finally {
      fs.rmSync(binDir, { force: true, recursive: true });
    }
  });
});

// region | Helpers

/** Points this process's `PATH` at the fakes alone, with their settings, which a spawned program inherits. */
function useFakes(binDir: string, env: Record<string, string>): void {
  process.env = { ...ORIGINAL_ENV, ...env, PATH: binDir };
}

// endregion | Helpers
