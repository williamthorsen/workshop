import fs from 'node:fs/promises';
import path from 'node:path';

import { isRecord } from '@williamthorsen/toolbelt.objects';

/** The path of the state's lock, relative to the store's directory. */
export const LOCK_PATH = 'ingest/state.lock';

/** The run that holds, or held, a state's lock. */
export interface LockHolder {
  readonly pid: number;
  readonly host: string;
  readonly startedAt: string;
}

/** What acquiring a lock needs from the process and the machine. */
export interface LockEffects {
  readonly pid: number;
  readonly host: string;
  readonly now: () => Date;
  readonly isProcessRunning: (pid: number) => boolean;
}

/** A held state lock. */
export interface StateLock {
  /** The holder of a stale lock that this acquisition replaced. */
  readonly reclaimed?: LockHolder;
  /** Removes the lock file, unless another run has since replaced it. */
  release(): Promise<void>;
}

/** A lock that another run holds or is replacing, or one that this run cannot prove stale. */
export class StateLockHeldError extends Error {
  override readonly name = 'StateLockHeldError';

  constructor(
    readonly file: string,
    readonly holder: LockHolder | undefined,
    /** The reclaim lock of another run that is replacing a stale lock, when that is what refused this run. */
    readonly reclaimFile?: string,
  ) {
    super(describeHeldLock(file, holder, reclaimFile));
  }
}

/**
 * Acquires the state lock of the store at `storeDir`. A lock whose holder is on this host and not running is stale,
 * and is replaced by one run at a time; any other existing lock throws a `StateLockHeldError`.
 */
export async function acquireStateLock(storeDir: string, effects: LockEffects): Promise<StateLock> {
  const file = path.join(storeDir, LOCK_PATH);
  const holder: LockHolder = { pid: effects.pid, host: effects.host, startedAt: effects.now().toISOString() };
  const content = `${JSON.stringify({ pid: holder.pid, host: holder.host, 'started-at': holder.startedAt })}\n`;

  if (await tryCreate(file, content, effects.pid)) return { release: () => releaseLock(file, content) };

  const existing = await readHolder(file);
  if (existing === undefined || existing.holder === undefined) throw new StateLockHeldError(file, existing?.holder);
  const stale = existing.holder.host === effects.host && !effects.isProcessRunning(existing.holder.pid);
  if (!stale) throw new StateLockHeldError(file, existing.holder);

  // Only the run that holds the reclaim lock replaces a stale lock, and it does so only while the lock is still the
  // stale one that it read, so that two runs that find the same stale lock cannot both proceed.
  const reclaimFile = `${file}${RECLAIM_SUFFIX}`;
  if (!(await tryCreate(reclaimFile, content, effects.pid))) {
    throw new StateLockHeldError(file, existing.holder, reclaimFile);
  }
  try {
    const current = await readHolder(file);
    if (current !== undefined && current.content !== existing.content) {
      throw new StateLockHeldError(file, current.holder);
    }
    await fs.rm(file, { force: true });
    if (!(await tryCreate(file, content, effects.pid))) {
      throw new StateLockHeldError(file, (await readHolder(file))?.holder);
    }
    return { reclaimed: existing.holder, release: () => releaseLock(file, content) };
  } finally {
    await fs.rm(reclaimFile, { force: true });
  }
}

/** Reports whether a process with the given pid is running on this machine. */
export function isProcessRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM means that the process exists and belongs to another user.
    return isRecord(error) && error['code'] === 'EPERM';
  }
}

// region | Helpers

/** Composes the message of a `StateLockHeldError`. */
function describeHeldLock(file: string, holder: LockHolder | undefined, reclaimFile: string | undefined): string {
  if (reclaimFile !== undefined) {
    return `${file} is stale, and another run is replacing it; remove ${reclaimFile} if no run is in progress`;
  }
  if (holder === undefined) return `${file} exists and does not name its holder; remove it if no run is in progress`;
  return `${file} is held by pid ${holder.pid} on ${holder.host} since ${holder.startedAt}`;
}

/** Parses a lock file's content, returning `undefined` for content that does not name a holder. */
function parseHolder(content: string): LockHolder | undefined {
  try {
    const value: unknown = JSON.parse(content);
    if (!isRecord(value)) return undefined;
    const { pid, host, 'started-at': startedAt } = value;
    if (typeof pid !== 'number' || typeof host !== 'string' || typeof startedAt !== 'string') return undefined;
    return { pid, host, startedAt };
  } catch {
    return undefined;
  }
}

/** Reads a lock file, returning `undefined` when it no longer exists. */
async function readHolder(file: string): Promise<{ content: string; holder: LockHolder | undefined } | undefined> {
  try {
    const content = await fs.readFile(file, 'utf8');
    return { content, holder: parseHolder(content) };
  } catch {
    return undefined;
  }
}

/** Removes the lock file when it still contains this run's content. */
async function releaseLock(file: string, content: string): Promise<void> {
  const current = await readHolder(file);
  if (current?.content === content) await fs.rm(file, { force: true });
}

/**
 * Creates the lock file with its whole content in one step, by linking a complete temporary file into place, and
 * reports whether it did; it does not when the lock file already exists.
 */
async function tryCreate(file: string, content: string, pid: number): Promise<boolean> {
  const temporary = `${file}.${pid}.tmp`;
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(temporary, content);
  try {
    await fs.link(temporary, file);
    return true;
  } catch (error) {
    if (isRecord(error) && error['code'] === 'EEXIST') return false;
    throw error;
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

/** The suffix of the lock that a run holds while it replaces a stale state lock. */
const RECLAIM_SUFFIX = '.reclaim';

// endregion | Helpers
