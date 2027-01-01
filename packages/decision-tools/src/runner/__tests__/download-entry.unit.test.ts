import { describe, expect, it } from 'vitest';

import { CATALOGUE } from '../../catalogue/catalogue.ts';
import { type DownloadEffects, downloadEntry } from '../download-entry.ts';

const entry = CATALOGUE['openjev-mlx-4bit'];
if (entry === undefined) throw new Error('The catalogue lacks openjev-mlx-4bit.');

const digests: Record<string, string> = {
  '/hf/helper/helper/shim.py': entry.helper.shim.sha256,
  '/hf/helper/helper/shim_mlx.py': entry.helper.shimMlx.sha256,
};

describe(downloadEntry, () => {
  it('downloads the model and the helper files at their revisions and returns their directories', async () => {
    const calls: string[][] = [];
    const effects = buildEffects({ calls });

    const outcome = await downloadEntry(entry, effects);

    expect(outcome).toStrictEqual({ ok: true, modelDir: '/hf/model', helperDir: '/hf/helper' });
    expect(calls).toStrictEqual([
      [
        'run',
        '--no-project',
        '--with',
        'huggingface-hub==1.32.0',
        'hf',
        'download',
        entry.model.repo,
        '--revision',
        entry.model.revision,
        '--json',
      ],
      [
        'run',
        '--no-project',
        '--with',
        'huggingface-hub==1.32.0',
        'hf',
        'download',
        entry.helper.repo,
        'helper/shim.py',
        'helper/shim_mlx.py',
        '--revision',
        entry.helper.revision,
        '--json',
      ],
    ]);
  });

  it('reports uv missing from PATH', async () => {
    const outcome = await downloadEntry(entry, { ...buildEffects(), runUv: () => Promise.resolve({ missing: true }) });

    expect(outcome).toStrictEqual({ ok: false, kind: 'missing-uv' });
  });

  it('reports a failed download with its repository and exit code', async () => {
    const effects = {
      ...buildEffects(),
      runUv: () => Promise.resolve({ missing: false as const, exitCode: 1, stdout: '' }),
    };

    const outcome = await downloadEntry(entry, effects);

    expect(outcome).toStrictEqual({
      ok: false,
      kind: 'failed',
      message: `downloading ${entry.model.repo} at ${entry.model.revision} failed (exit 1)`,
    });
  });

  it('reports output that does not contain a path', async () => {
    const effects = {
      ...buildEffects(),
      runUv: () => Promise.resolve({ missing: false as const, exitCode: 0, stdout: 'path=/hf/model\n' }),
    };

    const outcome = await downloadEntry(entry, effects);

    expect(outcome).toStrictEqual({
      ok: false,
      kind: 'failed',
      message: `downloading ${entry.model.repo} did not print its directory`,
    });
  });

  it('refuses a helper file whose digest differs from the pin', async () => {
    const effects = buildEffects({
      hash: (filePath) => (filePath.endsWith('shim_mlx.py') ? 'abc' : digests[filePath]),
    });

    const outcome = await downloadEntry(entry, effects);

    expect(outcome).toStrictEqual({
      ok: false,
      kind: 'failed',
      message: `/hf/helper/helper/shim_mlx.py has the SHA-256 digest abc, not the pinned ${entry.helper.shimMlx.sha256}`,
    });
  });

  it('reports a helper file that was not downloaded', async () => {
    const outcome = await downloadEntry(entry, buildEffects({ hash: () => undefined }));

    expect(outcome).toStrictEqual({
      ok: false,
      kind: 'failed',
      message: '/hf/helper/helper/shim.py was not downloaded',
    });
  });
});

// region | Helpers

/** Builds download effects whose `hf` prints a snapshot directory per repository as JSON. */
function buildEffects(
  options: { calls?: string[][]; hash?: (filePath: string) => string | undefined } = {},
): DownloadEffects {
  return {
    runUv: (args) => {
      options.calls?.push([...args]);
      const dir = args.includes(entry?.model.repo ?? '') ? '/hf/model' : '/hf/helper';
      return Promise.resolve({ missing: false, exitCode: 0, stdout: `${JSON.stringify({ path: dir })}\n` });
    },
    hashFile: options.hash ?? ((filePath) => digests[filePath]),
  };
}

// endregion | Helpers
