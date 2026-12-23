import os from 'node:os';

import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';
import { describeError } from '@williamthorsen/toolbelt.errors';
import {
  type SecretQuery,
  SecretStoreError,
  type WritableSecretStore,
} from '@williamthorsen/toolbelt.secrets/candidate';

import { resolveStoreSelection, type SelectionFlagValues } from './resolveStoreSelection.ts';
import type { ChildOutcome, ProducerOutcome, RunEffects } from './run.ts';
import { stripOneTrailingNewline } from './stripOneTrailingNewline.ts';

const EXIT_RUN_FAILURE = 125;
const EXIT_NOT_EXECUTABLE = 126;
const EXIT_NOT_FOUND = 127;
const EXIT_SIGNAL_BASE = 128;

const VARIABLE_NAME_PATTERN = /^[A-Za-z_]\w*$/;

/**
 * Resolves every `--env` spec, then every `--env-from` spec, stopping at the first that fails, then runs the command
 * with the resolved values in its environment and returns its exit code. A failure is reported by variable name
 * alone and returns 125 without starting the command. Neither a report nor anything else that this function writes
 * contains a secret or a producer's output.
 */
export async function runWithSecrets(
  commandLine: readonly string[],
  flags: SelectionFlagValues & { readonly env: readonly string[]; readonly envFrom: readonly string[] },
  effects: RunEffects,
  report: (message: string) => void,
): Promise<number> {
  const [command, ...args] = commandLine;
  // The parser refuses an empty required operand, so this only narrows the type.
  if (command === undefined) throw new Error('The command operand is empty.');

  const specs = parseSpecs(flags.env, flags.envFrom);
  let store: WritableSecretStore | undefined;
  function openStore(): WritableSecretStore {
    store ??= effects.createStore(resolveStoreSelection(flags, effects.readUserConfig));
    return store;
  }

  const variables: Record<string, string> = {};
  for (const spec of specs) {
    const resolution =
      spec.kind === 'store'
        ? resolveStoreSpec(spec.query, openStore)
        : await resolveProducerSpec(spec.command, effects.runProducer);
    if ('failure' in resolution) {
      report(`${spec.name}: ${resolution.failure}`);
      return EXIT_RUN_FAILURE;
    }
    if (resolution.value.includes('\0')) {
      report(`${spec.name}: The value contains a NUL byte, which an environment cannot hold.`);
      return EXIT_RUN_FAILURE;
    }
    variables[spec.name] = resolution.value;
  }

  return convertChildOutcome(command, await effects.runChild(command, args, variables), report);
}

// region | Helpers

/** Converts a child's outcome to this process's exit code, reporting a command that never started. */
function convertChildOutcome(command: string, outcome: ChildOutcome, report: (message: string) => void): number {
  if ('exitCode' in outcome) return outcome.exitCode;
  if ('signal' in outcome) return EXIT_SIGNAL_BASE + os.constants.signals[outcome.signal];

  const notFound = outcome.spawnError === 'not-found';
  report(`${command}: ${notFound ? 'command not found' : 'cannot be executed'}`);

  return notFound ? EXIT_NOT_FOUND : EXIT_NOT_EXECUTABLE;
}

/** Describes the item that a store spec names, which is an identifier rather than a secret. */
function describeItem({ account, service }: SecretQuery): string {
  return account === undefined ? `service "${service}"` : `service "${service}" and account "${account}"`;
}

/** Parses `NAME=<command>`, refusing a command that is blank. */
function parseProducerSpec(raw: string): SecretSpec {
  const { name, rest } = splitAssignment('--env-from', raw, 'NAME=<command>');
  if (rest.trim() === '') throw new UsageError(`--env-from ${name}: The command is empty.`);

  return { command: rest, kind: 'producer', name };
}

/**
 * Parses every `--env` spec, then every `--env-from` spec, refusing a malformed spec, an invalid or repeated
 * variable name, and an invocation that names no secret, before any value is read.
 */
function parseSpecs(envSpecs: readonly string[], envFromSpecs: readonly string[]): SecretSpec[] {
  const specs = [...envSpecs.map(parseStoreSpec), ...envFromSpecs.map(parseProducerSpec)];
  if (specs.length === 0) throw new UsageError('At least one --env or --env-from is required.');

  const seen = new Set<string>();
  for (const { name } of specs) {
    if (seen.has(name)) throw new UsageError(`The variable ${name} is set more than once.`);
    seen.add(name);
  }

  return specs;
}

/** Parses `NAME=<service>[:<account>]`, splitting the service from the account at the first colon. */
function parseStoreSpec(raw: string): SecretSpec {
  const { name, rest } = splitAssignment('--env', raw, 'NAME=<service>[:<account>]');
  const separator = rest.indexOf(':');
  const service = separator === -1 ? rest : rest.slice(0, separator);
  if (service === '') throw new UsageError(`--env ${name}: The service name is empty.`);

  return {
    kind: 'store',
    name,
    query: { account: separator === -1 ? undefined : rest.slice(separator + 1), service },
  };
}

/**
 * Runs a producer and takes its stdout without one trailing newline, describing a producer that could not start,
 * failed, or printed nothing in place of a value.
 */
async function resolveProducerSpec(command: string, runProducer: RunEffects['runProducer']): Promise<Resolution> {
  let outcome: ProducerOutcome;
  try {
    outcome = await runProducer(command);
  } catch {
    // Report a fixed message, since the error may quote what the producer wrote.
    return { failure: 'The producer could not be started.' };
  }
  if ('signal' in outcome) return { failure: `The producer was killed by ${outcome.signal}.` };
  if (outcome.exitCode !== 0) return { failure: `The producer exited ${outcome.exitCode}.` };

  const value = stripOneTrailingNewline(outcome.stdout);

  return value === '' ? { failure: 'The producer printed nothing.' } : { value };
}

/** Reads a secret from the store, describing a backend failure or an absent item in place of a value. */
function resolveStoreSpec(query: SecretQuery, openStore: () => WritableSecretStore): Resolution {
  let secret: string | undefined;
  try {
    secret = openStore().findSecret(query);
  } catch (error) {
    if (error instanceof SecretStoreError) return { failure: describeError(error) };
    throw error;
  }

  return secret === undefined ? { failure: `No secret is stored under ${describeItem(query)}.` } : { value: secret };
}

/** Splits a spec at its first `=` into a variable name, which must be a valid one, and the rest. */
function splitAssignment(flag: string, raw: string, form: string): { name: string; rest: string } {
  const separator = raw.indexOf('=');
  const name = separator === -1 ? '' : raw.slice(0, separator);
  if (separator === -1 || !VARIABLE_NAME_PATTERN.test(name)) {
    throw new UsageError(`${flag} ${raw}: Expected ${form}, where NAME is a valid variable name.`);
  }

  return { name, rest: raw.slice(separator + 1) };
}

/** The value of a spec, or a fixed description of why it could not be read. */
type Resolution = { readonly failure: string } | { readonly value: string };

/** A variable to set, with the source of its value. */
type SecretSpec =
  | { readonly command: string; readonly kind: 'producer'; readonly name: string }
  | { readonly kind: 'store'; readonly name: string; readonly query: SecretQuery };

// endregion | Helpers
