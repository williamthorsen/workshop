import { readFileSync, realpathSync } from 'node:fs';

/**
 * Reports whether a program found on `PATH` runs the script: The program is a link to the script, as an npm global
 * install leaves it, or a launcher whose text names the script's path, as a pnpm shim does in its `exec` line.
 */
export function runsScript(programPath: string, scriptPath: string): boolean {
  const programRealPath = resolveRealPath(programPath);
  if (programRealPath === undefined) return false;
  if (programRealPath === resolveRealPath(scriptPath)) return true;

  try {
    return readFileSync(programPath, 'utf8').includes(scriptPath);
  } catch {
    return false;
  }
}

// region | Helpers

/** Resolves a path's real path, or `undefined` when the path does not exist. */
function resolveRealPath(filePath: string): string | undefined {
  try {
    return realpathSync(filePath);
  } catch {
    return undefined;
  }
}

// endregion | Helpers
