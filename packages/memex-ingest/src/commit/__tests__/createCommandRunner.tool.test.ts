import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { createCommandRunner } from '../createCommandRunner.ts';

describe(createCommandRunner, () => {
  it('runs the command in the given directory and reports a zero exit', async () => {
    using tree = createTempTree({ 'store/marker.txt': '' });
    const cwd = tree.resolve('store');

    const outcome = await createCommandRunner().run(
      [process.execPath, '-e', 'process.stderr.write(process.cwd())'],
      cwd,
    );

    expect(outcome).toStrictEqual({ status: 'exited', code: 0, stderr: cwd });
  });

  it('reports a non-zero exit with its stderr', async () => {
    using tree = createTempTree({});

    const outcome = await createCommandRunner().run(
      [process.execPath, '-e', 'process.stderr.write("rejected\\n"); process.exit(3)'],
      tree.dir,
    );

    expect(outcome).toStrictEqual({ status: 'exited', code: 3, stderr: 'rejected\n' });
  });

  it('reports a command that runs past the limit as timed out', async () => {
    using tree = createTempTree({});

    const outcome = await createCommandRunner({ timeoutMs: 200 }).run(
      [process.execPath, '-e', 'setTimeout(() => {}, 10_000)'],
      tree.dir,
    );

    expect(outcome.status).toBe('timed-out');
  });

  it('kills a command that ignores SIGTERM once the grace period after the limit has passed', async () => {
    using tree = createTempTree({});
    const startedAt = Date.now();

    const outcome = await createCommandRunner({ timeoutMs: 300, killGraceMs: 200 }).run(
      [process.execPath, '-e', 'process.on("SIGTERM", () => {}); setTimeout(() => {}, 10_000)'],
      tree.dir,
    );

    expect(outcome.status).toBe('timed-out');
    expect(Date.now() - startedAt).toBeLessThan(5000);
  });

  it('reports a command that cannot start as errored', async () => {
    using tree = createTempTree({});

    const outcome = await createCommandRunner().run(['memex-ingest-missing-command'], tree.dir);

    expect(outcome).toMatchObject({ status: 'errored', error: expect.stringContaining('ENOENT') });
  });
});
