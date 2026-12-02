import { readlinkSync } from 'node:fs';
import path from 'node:path';

/** Describes a profile that a running Chrome holds open, with the remedy. */
export function describeLiveLock(profileDir: string, pid: number): string {
  return `Chrome is running on ${profileDir} (pid ${pid}); quit that Chrome completely, then retry`;
}

/**
 * Returns the pid of the Chrome that holds `profileDir` open, or `undefined` when the profile is closed or its lock is
 * stale. Chrome's `SingletonLock` is a symlink whose target is `<hostname>-<pid>`.
 */
export function findLiveLock(profileDir: string): number | undefined {
  let target: string;
  try {
    target = readlinkSync(path.join(profileDir, 'SingletonLock'));
  } catch {
    return undefined;
  }

  const pid = Number(target.slice(target.lastIndexOf('-') + 1));
  if (!Number.isSafeInteger(pid) || pid <= 0) return undefined;

  return isProcessAlive(pid) ? pid : undefined;
}

// region | Helpers

/** Reports whether a process with `pid` exists, including one that this user may not signal. */
function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
}

// endregion | Helpers
