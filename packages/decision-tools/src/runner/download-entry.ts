import { isRecord } from '@williamthorsen/toolbelt.objects';

import { type CatalogueEntry, type HelperFile, HUGGINGFACE_HUB_REQUIREMENT } from '../catalogue/catalogue.ts';

/**
 * Downloads the entry's weights and server code into the Hugging Face cache at their pinned revisions, and checks the
 * server code's digests. A download already in the cache returns at once.
 */
export async function downloadEntry(entry: CatalogueEntry, effects: DownloadEffects): Promise<DownloadOutcome> {
  const model = await download(effects, entry.model.repo, entry.model.revision, []);
  if (!model.ok) return model;

  const helperFiles = [entry.helper.shim, entry.helper.shimMlx];
  const helper = await download(
    effects,
    entry.helper.repo,
    entry.helper.revision,
    helperFiles.map((file) => file.path),
  );
  if (!helper.ok) return helper;

  for (const file of helperFiles) {
    const problem = checkDigest(effects, helper.dir, file);
    if (problem !== undefined) return { ok: false, kind: 'failed', message: problem };
  }
  return { ok: true, modelDir: model.dir, helperDir: helper.dir };
}

/** The process and filesystem effects of a download. */
export interface DownloadEffects {
  /** Runs `uv` with the arguments, passing its stderr through, and resolves to its exit code and stdout. */
  readonly runUv: (
    args: readonly string[],
  ) => Promise<{ missing: true } | { missing: false; exitCode: number; stdout: string }>;
  /** Returns the SHA-256 digest of a file in hex, or `undefined` when the file cannot be read. */
  readonly hashFile: (filePath: string) => string | undefined;
}

/** The snapshot directories of a completed download, or why the download failed. */
export type DownloadOutcome =
  | { readonly ok: true; readonly modelDir: string; readonly helperDir: string }
  | { readonly ok: false; readonly kind: 'missing-uv' }
  | { readonly ok: false; readonly kind: 'failed'; readonly message: string };

// region | Helpers

/** Returns a problem when a downloaded helper file does not have its pinned digest. */
function checkDigest(effects: DownloadEffects, dir: string, file: HelperFile): string | undefined {
  const filePath = `${dir}/${file.path}`;
  const digest = effects.hashFile(filePath);
  if (digest === undefined) return `${filePath} was not downloaded`;
  if (digest !== file.sha256) return `${filePath} has the SHA-256 digest ${digest}, not the pinned ${file.sha256}`;
  return undefined;
}

/**
 * Downloads one repository, or some of its files, and returns the snapshot directory from `hf`'s JSON output; its
 * default format depends on the environment, printing a bare path at a terminal and `path=<dir>` to an agent.
 */
async function download(
  effects: DownloadEffects,
  repo: string,
  revision: string,
  files: readonly string[],
): Promise<
  { ok: true; dir: string } | { ok: false; kind: 'missing-uv' } | { ok: false; kind: 'failed'; message: string }
> {
  const result = await effects.runUv([
    'run',
    '--no-project',
    '--with',
    HUGGINGFACE_HUB_REQUIREMENT,
    'hf',
    'download',
    repo,
    ...files,
    '--revision',
    revision,
    '--json',
  ]);
  if (result.missing) return { ok: false, kind: 'missing-uv' };
  if (result.exitCode !== 0) {
    return {
      ok: false,
      kind: 'failed',
      message: `downloading ${repo} at ${revision} failed (exit ${result.exitCode})`,
    };
  }
  const dir = readPath(result.stdout);
  if (dir === undefined)
    return { ok: false, kind: 'failed', message: `downloading ${repo} did not print its directory` };
  return { ok: true, dir };
}

/** Returns the `path` of `hf download --json`'s output, or `undefined` when the output does not contain one. */
function readPath(stdout: string): string | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return undefined;
  }
  return isRecord(parsed) && typeof parsed['path'] === 'string' && parsed['path'] !== '' ? parsed['path'] : undefined;
}

// endregion | Helpers
