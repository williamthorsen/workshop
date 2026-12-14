import path from 'node:path';

import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import { deriveRepoName } from './deriveRepoName.ts';
import { describeError } from './reportFailures.ts';
import type { RunEffects } from './RunEffects.ts';

/** The ledger's path relative to the home directory. */
export const LEDGER_PATH = '.config/thor-jira/work-item-repos.json';

const LEDGER_VERSION = 1;

/** The effects through which the ledger is read and written. */
export type LedgerEffects = Pick<RunEffects, 'homeDir' | 'readTextFileIfExists' | 'writeTextFile'>;

/** Maps each work item key to the repos in which its work is done. */
export type WorkItemLedger = ReadonlyMap<string, readonly string[]>;

/**
 * Reads the ledger, treating a missing or blank file as an empty ledger. A file that is not a ledger of the known
 * version is a usage error naming the file.
 *
 * @internal
 */
export function readLedger(effects: LedgerEffects): WorkItemLedger {
  const ledgerPath = resolveLedgerPath(effects);
  const text = effects.readTextFileIfExists(ledgerPath);
  if (text === undefined || text.trim() === '') return new Map();

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new UsageError(`${ledgerPath} is not valid JSON: ${describeError(error)}`, { cause: error });
  }

  return parseLedger(parsed, ledgerPath);
}

/**
 * Returns the ledger's absolute path under the home directory.
 *
 * @internal
 */
export function resolveLedgerPath(effects: Pick<RunEffects, 'homeDir'>): string {
  return path.join(effects.homeDir(), LEDGER_PATH);
}

/**
 * Writes the ledger with its keys sorted, so that the file changes only where an entry does.
 *
 * @internal
 */
export function writeLedger(effects: LedgerEffects, ledger: WorkItemLedger): void {
  const workItems = Object.fromEntries([...ledger].toSorted(([a], [b]) => compareKeys(a, b)));

  effects.writeTextFile(
    resolveLedgerPath(effects),
    `${JSON.stringify({ version: LEDGER_VERSION, workItems }, undefined, 2)}\n`,
  );
}

// region | Helpers

/** Orders work item keys by project, then by number, so that `PROJ-9` precedes `PROJ-10`. */
function compareKeys(a: string, b: string): number {
  return a.localeCompare(b, 'en', { numeric: true });
}

/** Reports whether a value is a plain object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Reports whether a value is an array of strings. */
function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

/**
 * Validates the parsed file's shape, naming the file and the first fault that it finds. Each recorded repo reads as
 * the name that `deriveRepoName` derives from it, and a key without any such name is left out.
 */
function parseLedger(value: unknown, ledgerPath: string): WorkItemLedger {
  if (!isRecord(value)) throw new UsageError(`${ledgerPath} is not a JSON object.`);
  if (value['version'] !== LEDGER_VERSION) {
    throw new UsageError(`${ledgerPath} has version ${JSON.stringify(value['version'])}; expected ${LEDGER_VERSION}.`);
  }
  if (!isRecord(value['workItems'])) throw new UsageError(`${ledgerPath} does not contain a \`workItems\` object.`);

  const ledger = new Map<string, readonly string[]>();
  const entries = Object.entries(value['workItems']);
  for (const [key, repos] of entries) {
    if (!isStringArray(repos)) {
      throw new UsageError(`${ledgerPath}: the entry for ${key} is not an array of repo names.`);
    }
    const names = [...new Set(repos.flatMap((repo) => deriveRepoName(repo) ?? []))];
    if (names.length > 0) ledger.set(key, names);
  }

  return ledger;
}

// endregion | Helpers
