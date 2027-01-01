import { isRecord } from '@williamthorsen/toolbelt.objects';

/**
 * Returns the physical footprint, in bytes, of the processes in a process group, as macOS's `footprint` reports it;
 * GPU buffers in unified memory count there and not in the resident size. A process that exits between listing and
 * sampling, or whose sample fails, is left out; `undefined` means that no process could be sampled. When `pgrep`
 * cannot list processes at all, as under a sandbox that hides other processes, only the group's leader is sampled.
 */
export async function sampleFootprint(pgid: number, effects: FootprintEffects): Promise<number | undefined> {
  const listed = await effects.runCommand('pgrep', ['-g', String(pgid)]);
  const pids = listed.exitCode === 0 ? listed.stdout.split('\n').filter((line) => /^\d+$/.test(line.trim())) : [];
  // pgrep exits 1 when nothing matches and higher when it cannot read the process list
  if (listed.exitCode > 1) pids.push(String(pgid));

  let total: number | undefined;
  for (const pid of pids) {
    const bytes = await sampleOne(pid.trim(), effects);
    if (bytes !== undefined) total = (total ?? 0) + bytes;
  }
  return total;
}

/** The commands that a sample runs. */
export interface FootprintEffects {
  /** Runs a command and resolves to its exit code and stdout, with a non-zero code when it cannot start. */
  readonly runCommand: (command: string, args: readonly string[]) => Promise<{ exitCode: number; stdout: string }>;
  /** Returns a path for a temporary file that `footprint` writes its JSON to, and removes it after the callback. */
  readonly withTempFile: <T>(callback: (filePath: string) => Promise<T>) => Promise<T>;
  /** Returns a file's contents, or `undefined` when it cannot be read. */
  readonly readFile: (filePath: string) => string | undefined;
}

// region | Helpers

/**
 * Reads `auxiliary.phys_footprint` of one process. The top-level `footprint` field reads 0 when the region walk is
 * not permitted, as under a sandbox, whereas the auxiliary value comes from the kernel's accounting.
 */
function readPhysFootprint(json: string | undefined): number | undefined {
  if (json === undefined) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return undefined;
  }
  if (!isRecord(parsed) || !Array.isArray(parsed['processes'])) return undefined;
  const sampled: unknown = parsed['processes'][0];
  if (!isRecord(sampled) || !isRecord(sampled['auxiliary'])) return undefined;
  const bytes = sampled['auxiliary']['phys_footprint'];
  return typeof bytes === 'number' ? bytes : undefined;
}

/** Samples one process's footprint. */
function sampleOne(pid: string, effects: FootprintEffects): Promise<number | undefined> {
  return effects.withTempFile(async (filePath) => {
    await effects.runCommand('footprint', ['--pid', pid, '--noCategories', '--json', filePath]);
    return readPhysFootprint(effects.readFile(filePath));
  });
}

// endregion | Helpers
