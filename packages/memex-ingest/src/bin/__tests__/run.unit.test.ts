import { describe, expect, it } from 'vitest';

import { run } from '../run.ts';
import { createRunEffects } from '../test-utils/createRunEffects.ts';
import { runWithBuffers } from '../test-utils/runWithBuffers.ts';

describe(run, () => {
  it('if argv is empty, prints the help with the exit codes and succeeds', async () => {
    const result = await runWithBuffers([], createRunEffects('/'));

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toMatch(/^Usage: memex-ingest/m);
    expect(result.stdout).toMatch(/Exit codes:/);
  });

  it('prints the version under --version', async () => {
    await expect(runWithBuffers(['--version'], createRunEffects('/'))).resolves.toStrictEqual({
      exitCode: 0,
      stderr: '',
      stdout: '1.2.3\n',
    });
  });

  it('if the command is unknown, suggests the nearest one and exits 2', async () => {
    const result = await runWithBuffers(['stat'], createRunEffects('/'));

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toMatch(/Did you mean 'state'\?/);
  });
});
