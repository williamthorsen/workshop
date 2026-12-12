import path from 'node:path';

import { expandTilde } from '../portable/paths.ts';
import type { Registry, RegistryEntry } from '../registry/registry.ts';
import {
  assertWritable,
  listChangedTiers,
  saveRegistry,
  writeGitHubFields,
  writeStack,
} from '../registry/write-registry.ts';
import { detectStack } from '../stacks/stack-detection.ts';
import {
  findUnexpandablePath,
  formatEntryName,
  PROG,
  readRunRegistry,
  reportFailure,
  TIER_FLAGS,
  type VerbRun,
} from './verb-run.ts';

/**
 * Runs `scan`: reports each entry whose stack, visibility, or runner differs from its clone and GitHub, and rewrites
 * them under `--write`.
 */
export function runScan(run: VerbRun, isWrite: boolean): number {
  const registry = readRunRegistry(run);
  if (typeof registry === 'string') return reportFailure(run, registry);
  const unexpandable = findUnexpandablePath(run, registry.entries);
  if (unexpandable !== undefined) return reportFailure(run, unexpandable);
  if (registry.entries.some((entry) => entry.path === undefined)) {
    return reportFailure(run, `registry entry has no path: ${run.file}`);
  }
  let isChanged = false;
  const clonelessLabels: string[] = [];
  for (const entry of registry.entries) {
    const label = formatEntryName(entry);
    const changes: string[] = [];
    const cloneDir = expandTilde(entry.path ?? '', run.home);
    const detectedStack = run.adapters.isDirectory(cloneDir) ? scanClone(run, cloneDir, label) : undefined;
    if (detectedStack === undefined) {
      clonelessLabels.push(label);
    } else if (typeof detectedStack === 'string') {
      run.stderr(`${PROG}: ${label}: cannot list the tracked files: ${detectedStack}; the stack is kept`);
    } else {
      changes.push(
        ...detectedStack.filter((name) => !entry.stack.includes(name)).map((name) => `+${name}`),
        ...entry.stack
          .toSorted()
          .filter((name) => !detectedStack.includes(name))
          .map((name) => `-${name}`),
      );
      writeStack(registry, entry, detectedStack);
    }
    changes.push(...scanGitHub(run, registry, entry, label));
    if (entry.visibility === 'public' && entry.runner !== undefined) {
      run.stderr(
        `${PROG}: ${label}: public repo routes CI to runner ${entry.runner}; a self-hosted runner must not run a fork's pull request`,
      );
    }
    if (changes.length === 0) continue;
    run.stdout(`${label}: ${changes.join(' ')}`);
    isChanged = true;
  }
  if (clonelessLabels.length > 0) {
    run.stderr(`${PROG}: no clone on this machine, so the stack is kept, for: ${clonelessLabels.join(', ')}`);
  }

  if (!isWrite || !isChanged) return 0;
  // Check every changed tier before writing either, so that a refusal leaves both files as they were.
  for (const tierName of listChangedTiers(registry)) {
    const { file } = registry.tiers[tierName];
    const refusal =
      file === undefined
        ? `cannot write the ${tierName} tier: it has no file`
        : assertWritable(file, run.adapters.readCurrentBranch, TIER_FLAGS[tierName]);
    if (refusal !== undefined) return reportFailure(run, refusal);
  }
  saveRegistry(registry);
  return 0;
}

/**
 * Returns the stack names that a clone's tracked files signal, reporting each unreadable manifest on stderr, or the
 * reason that the clone's tracked files cannot be listed.
 */
export function scanClone(run: VerbRun, cloneDir: string, label: string = cloneDir): string[] | string {
  const trackedPaths = run.adapters.listTrackedFiles(cloneDir);
  if (typeof trackedPaths === 'string') return trackedPaths;
  const detection = detectStack(trackedPaths, (trackedPath) => run.adapters.readFile(path.join(cloneDir, trackedPath)));
  for (const problem of detection.problems) run.stderr(`${PROG}: ${label}: ${problem}`);
  return detection.stack;
}

// region | Helpers

/**
 * Reads an entry's visibility and runner from GitHub, writes the values that differ into the entry, and returns the
 * changes as `scan` reports them. A value that cannot be read is reported on stderr and kept.
 */
function scanGitHub(run: VerbRun, registry: Registry, entry: RegistryEntry, label: string): string[] {
  if (entry.repo === undefined) {
    run.stderr(`${PROG}: ${label}: no repo; its visibility and runner are kept`);
    return [];
  }
  const facts = run.github(entry.repo);
  if (typeof facts === 'string') {
    run.stderr(`${PROG}: ${label}: cannot read GitHub: ${facts}; its visibility and runner are kept`);
    return [];
  }
  let runner = facts.runner;
  if (facts.runnerProblem !== undefined) {
    run.stderr(`${PROG}: ${label}: CI_RUNS_ON ${facts.runnerProblem}; its runner is kept`);
    runner = entry.runner;
  }
  const changes: string[] = [];
  if (facts.visibility !== entry.visibility) changes.push(`visibility=${facts.visibility}`);
  if (runner !== entry.runner) changes.push(runner === undefined ? '-runner' : `runner=${runner}`);
  if (changes.length > 0) writeGitHubFields(registry, entry, { runner, visibility: facts.visibility });
  return changes;
}

// endregion | Helpers
