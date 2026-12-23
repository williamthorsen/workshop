import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { isRecord } from '@williamthorsen/toolbelt.objects';

/** Locates the file in which `run` records when the expiry check last completed on this Mac. */
export function findCheckRecordPath(homeDir: string): string {
  return path.join(homeDir, 'Library/Application Support/thor-secret/expiry-check.json');
}

/**
 * Reports whether the check is stale: It has never completed, or it last completed longer ago than a daily check
 * allows for a day that the Mac spent off.
 */
export function isCheckStale(lastCompleted: Date | undefined, now: Date): boolean {
  return lastCompleted === undefined || now.getTime() - lastCompleted.getTime() > STALE_AFTER_MILLISECONDS;
}

/** Reads when the check last completed, or returns `undefined` when the record is missing or unreadable. */
export function readLastCompleted(filePath: string): Date | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return undefined;
  }
  if (!isRecord(parsed) || typeof parsed['lastCompletedAt'] !== 'string') return undefined;

  const time = new Date(parsed['lastCompletedAt']);
  return Number.isNaN(time.getTime()) ? undefined : time;
}

/** The time after which a check that has not completed again is stale. */
export const STALE_AFTER_MILLISECONDS = 48 * 60 * 60 * 1000;

/** Records when the check completed, replacing the record in one rename so that a reader never sees half of it. */
export function writeLastCompleted(filePath: string, time: Date): void {
  mkdirSync(path.dirname(filePath), { recursive: true });

  const temporaryPath = `${filePath}.${process.pid}.tmp`;
  writeFileSync(temporaryPath, `${JSON.stringify({ lastCompletedAt: time.toISOString() })}\n`);
  renameSync(temporaryPath, filePath);
}
