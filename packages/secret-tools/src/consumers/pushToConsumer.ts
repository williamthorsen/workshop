import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import { CONSUMER_TYPES, type ConsumerAddress, parseConsumerAddress } from './parseConsumerAddress.ts';
import type { ConsumerCliResult, ConsumerProgram, RunConsumerCli } from './runConsumerCli.ts';
import {
  findLayoutProblem,
  findStaleEntryProblem,
  parseVariableEntries,
  type VariableEntry,
  type VariableTarget,
} from './variableLayout.ts';

/**
 * Copies a value to the consumer at `address`, or under `dryRun` runs only the reads that precede the write. Every
 * failure of the consumer is returned as an outcome, so that the caller goes on to the next consumer, and the value
 * reaches `gh` or `vercel` on stdin alone and never appears in an outcome. An `undefined` value, which a `#username`
 * consumer of an item without a username receives, fails before any read.
 */
export function pushToConsumer(address: string, value: string | undefined, options: PushOptions): ConsumerPushOutcome {
  let consumer: ConsumerAddress;
  try {
    consumer = parseConsumerAddress(address);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;

    const forms = CONSUMER_TYPES.map(({ form }) => form).join(' or ');
    return { address, status: 'failed', detail: `not a consumer address; a consumer is addressed as ${forms}` };
  }
  if (value === undefined) return { address, status: 'failed', detail: `the item does not have a ${consumer.field}` };

  const problem =
    consumer.type === 'github' ? pushToGithub(consumer, value, options) : pushToVercel(consumer, value, options);
  if (problem !== undefined) return { address, status: 'failed', detail: problem };
  if (options.dryRun) return { address, status: 'would-push' };

  return { address, status: 'pushed', pushedAt: `${options.now().toISOString().slice(0, 19)}Z` };
}

/** The outcome of one consumer's push. */
export type ConsumerPushOutcome =
  | { readonly address: string; readonly detail: string; readonly status: 'failed' }
  | { readonly address: string; readonly pushedAt: string; readonly status: 'pushed' }
  | { readonly address: string; readonly status: 'would-push' };

/** What a push takes besides the consumer and the value. */
export interface PushOptions {
  /** Runs the reads that precede the write and writes nothing. */
  readonly dryRun: boolean;
  /** Returns the time that a successful push records. */
  readonly now: () => Date;
  readonly runCli: RunConsumerCli;
}

// region | Helpers

/** The name of each program's install, which a message names when the program is not on `PATH`. */
const PROGRAM_PRODUCTS: Readonly<Record<ConsumerProgram, string>> = { gh: 'the GitHub CLI', vercel: 'the Vercel CLI' };

/**
 * Describes a run that did not succeed, from the last line of its stderr, which is withheld when it contains the
 * value; returns `undefined` for a run that exited 0.
 */
function describeFailure(program: ConsumerProgram, result: ConsumerCliResult, value: string): string | undefined {
  if (result.kind === 'missing') return `${program} is not on PATH; install ${PROGRAM_PRODUCTS[program]}`;
  if (result.kind === 'failed') return `${program} ${result.detail}`;
  if (result.status === 0) return undefined;

  const line = result.stderr
    .split('\n')
    .map((text) => text.trim())
    .findLast((text) => text !== '');
  if (line === undefined) return `${program} exited ${result.status}`;
  if (line.includes(value)) {
    return `${program} exited ${result.status}; its report is withheld, since it may contain the secret`;
  }

  return line;
}

/** Sets a repository's Actions secret, returning why it failed or `undefined`. A dry run has nothing to read. */
function pushToGithub(consumer: ConsumerAddress, value: string, { dryRun, runCli }: PushOptions): string | undefined {
  if (dryRun) return undefined;

  const repository = `${consumer.owner}/${consumer.container}`;
  return describeFailure(
    'gh',
    runCli('gh', ['secret', 'set', consumer.name, '--repo', repository], { stdin: value }),
    value,
  );
}

/**
 * Sets a project's sensitive variable for Production and Preview, refusing a variable whose entries one write cannot
 * replace, then lists the entries again to confirm that the write replaced the value. Returns why it failed, or
 * `undefined`. A dry run stops after the layout check.
 */
function pushToVercel(consumer: ConsumerAddress, value: string, { dryRun, runCli }: PushOptions): string | undefined {
  const target: VariableTarget = { name: consumer.name, project: consumer.container, scope: consumer.owner };
  const scopeArgs = ['--scope', target.scope];

  /** Lists the variable's entries, returning them or why the listing failed. */
  function listEntries(): string | VariableEntry[] {
    const result = runCli('vercel', ['env', 'ls', '--project', target.project, '--json', ...scopeArgs]);
    const failure = describeFailure('vercel', result, value);
    if (failure !== undefined) return failure;

    const entries = result.kind === 'ran' ? parseVariableEntries(result.stdout, target.name) : undefined;
    return entries ?? 'vercel env ls returned output of an unexpected shape';
  }

  const before = listEntries();
  if (typeof before === 'string') return before;
  const layoutProblem = findLayoutProblem(before, target);
  if (layoutProblem !== undefined || dryRun) return layoutProblem;

  const args = ['env', 'add', target.name, '--environment', 'production,preview', '--sensitive', '--force', '--yes'];
  const written = runCli('vercel', [...args, '--project', target.project, ...scopeArgs], { stdin: value });
  const writeFailure = describeFailure('vercel', written, value);
  if (writeFailure !== undefined) return writeFailure;

  const after = listEntries();
  if (typeof after === 'string') return after;
  const updatedAtBefore = before.find((entry) => entry.targets.includes('production'))?.updatedAt;

  return findStaleEntryProblem(after, updatedAtBefore, target);
}

// endregion | Helpers
