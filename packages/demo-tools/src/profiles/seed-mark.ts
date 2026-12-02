import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { isRecord } from '@williamthorsen/toolbelt.objects';

/** The file in a clone's root that records the seed mark from which the clone was made. */
export const CLONE_RECORD_FILE = 'thor-demo-clone.json';

/** The file in the seed's root that records when the seed last changed, through `login` or `profile reset`. */
export const SEED_MARK_FILE = 'thor-demo-seed.json';

/** What a clone's record states: the seed mark at the time of the copy, `undefined` for a seed without a mark. */
export interface CloneRecord {
  readonly seedChangedAt: string | undefined;
}

/** Creates the seed if needed and records a new mark, which makes every existing clone out of date. */
export function markSeedChanged(seedDir: string, changedAt: Date = new Date()): void {
  mkdirSync(seedDir, { recursive: true });
  writeFileSync(path.join(seedDir, SEED_MARK_FILE), `${JSON.stringify({ changedAt: changedAt.toISOString() })}\n`);
}

/** Returns the clone's record, or `undefined` when the clone or its record is absent or unreadable. */
export function readCloneRecord(cloneDir: string): CloneRecord | undefined {
  const content = readJson(path.join(cloneDir, CLONE_RECORD_FILE));
  if (!isRecord(content)) return undefined;

  const { seedChangedAt } = content;
  if (seedChangedAt === null) return { seedChangedAt: undefined };
  return typeof seedChangedAt === 'string' ? { seedChangedAt } : undefined;
}

/** Returns the seed's mark, or `undefined` when the seed has never been marked. */
export function readSeedMark(seedDir: string): string | undefined {
  const content = readJson(path.join(seedDir, SEED_MARK_FILE));
  if (!isRecord(content)) return undefined;

  const { changedAt } = content;
  return typeof changedAt === 'string' ? changedAt : undefined;
}

/** Records in the clone the seed mark from which it was made. */
export function writeCloneRecord(cloneDir: string, seedChangedAt: string | undefined): void {
  writeFileSync(
    path.join(cloneDir, CLONE_RECORD_FILE),
    `${JSON.stringify({ seedChangedAt: seedChangedAt ?? null })}\n`,
  );
}

// region | Helpers

/** Returns the parsed content of the JSON file at `filePath`, or `undefined` when it is absent or malformed. */
function readJson(filePath: string): unknown {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return undefined;
  }
}

// endregion | Helpers
