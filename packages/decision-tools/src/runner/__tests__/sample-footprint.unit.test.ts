import { describe, expect, it } from 'vitest';

import { type FootprintEffects, sampleFootprint } from '../sample-footprint.ts';

describe(sampleFootprint, () => {
  it('sums the physical footprint of every process in the group', async () => {
    const effects = buildEffects({ pgrep: '100\n101\n', footprints: { 100: 1000, 101: 17_000 } });

    await expect(sampleFootprint(100, effects)).resolves.toBe(18_000);
  });

  it('leaves out a process whose sample fails', async () => {
    const effects = buildEffects({ pgrep: '100\n101\n', footprints: { 100: 1000 } });

    await expect(sampleFootprint(100, effects)).resolves.toBe(1000);
  });

  it('samples the leader alone when pgrep cannot list processes', async () => {
    const effects = buildEffects({ pgrep: '', pgrepExit: 3, footprints: { 100: 5000, 101: 7000 } });

    await expect(sampleFootprint(100, effects)).resolves.toBe(5000);
  });

  it('returns undefined when the group has no processes', async () => {
    const effects = buildEffects({ pgrep: '', pgrepExit: 1, footprints: {} });

    await expect(sampleFootprint(100, effects)).resolves.toBeUndefined();
  });
});

// region | Helpers

/** Builds effects whose `pgrep` prints the given PIDs and whose `footprint` writes JSON for the known PIDs. */
function buildEffects(options: {
  pgrep: string;
  pgrepExit?: number;
  footprints: Record<number, number>;
}): FootprintEffects {
  const files = new Map<string, string>();
  return {
    runCommand: (command, args) => {
      if (command === 'pgrep') return Promise.resolve({ exitCode: options.pgrepExit ?? 0, stdout: options.pgrep });
      const pid = Number(args[1] ?? '');
      const bytes = options.footprints[pid];
      if (bytes === undefined) return Promise.resolve({ exitCode: 1, stdout: '' });
      const json = { processes: [{ pid, footprint: 0, auxiliary: { phys_footprint: bytes } }] };
      files.set(args[4] ?? '', JSON.stringify(json));
      return Promise.resolve({ exitCode: 0, stdout: '' });
    },
    withTempFile: (callback) => callback(`/tmp/footprint-${files.size}.json`),
    readFile: (filePath) => files.get(filePath),
  };
}

// endregion | Helpers
