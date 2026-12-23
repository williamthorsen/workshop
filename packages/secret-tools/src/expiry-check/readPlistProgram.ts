import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';

/**
 * Reads the `ProgramArguments` of an installed plist with `plutil`, or returns `undefined` when the plist does not
 * exist. Rejects when `plutil` cannot read the plist or the key is not a list of strings.
 */
export async function readPlistProgram(
  plistPath: string,
  { plutilPath = DEFAULT_PLUTIL_PATH }: ReadPlistProgramOptions = {},
): Promise<string[] | undefined> {
  if (!existsSync(plistPath)) return undefined;

  const output = await new Promise<string>((resolve, reject) => {
    void execFile(
      plutilPath,
      ['-extract', 'ProgramArguments', 'json', '-o', '-', plistPath],
      (error, stdout, stderr) => {
        if (error === null) resolve(stdout);
        else reject(new Error(`plutil could not read ${plistPath}: ${stderr.trim() || error.message}`));
      },
    );
  });

  const parsed: unknown = JSON.parse(output);
  if (!isStringList(parsed)) throw new Error(`${plistPath}: ProgramArguments is not a list of strings`);

  return parsed;
}

/** Where `readPlistProgram` finds `plutil`. */
export interface ReadPlistProgramOptions {
  readonly plutilPath?: string;
}

// region | Helpers

const DEFAULT_PLUTIL_PATH = '/usr/bin/plutil';

/** Reports whether a value is a list of strings. */
function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item: unknown) => typeof item === 'string');
}

// endregion | Helpers
