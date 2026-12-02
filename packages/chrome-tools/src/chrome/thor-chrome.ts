import {
  type FlagSchema,
  type OperandDefinition,
  parseArgs,
  ParseError,
  type ParseResult,
  type ParseSpec,
} from '@williamthorsen/toolbelt.cli/candidate';

import type { CommandOutput } from '../shared/output.ts';
import { type DeleteOptions, deleteProfiles } from './delete.ts';
import { quitIdleProfiles } from './idle.ts';
import {
  createInvocation,
  type Invocation,
  type JsonValue,
  type OutputFormat,
  refuse,
  type ThorChromeDeps,
  ThorChromeRefusal,
  USAGE_CODE,
} from './invocation.ts';
import { launchProfile } from './launch.ts';
import { listProfiles } from './list.ts';
import { assertValidPort } from './ports.ts';
import { createProcessDeps } from './process-deps.ts';
import { resolveProfileEntry } from './profiles.ts';
import { quitProfiles } from './quit.ts';
import { stringifyJson } from './render.ts';
import { renderRefusalJson, renderResultJson } from './render-json.ts';
import {
  renderOutcomeText,
  renderRefusalText,
  renderResultText,
  type TextContext,
  type TextLine,
} from './render-text.ts';
import { deriveExitStatus, type OutcomeObserver, type VerbResult } from './results.ts';
import { runServeProxy, SERVE_PROXY_VERB, type ServeProxyOptions } from './serve-proxy.ts';
import { showInstancePage } from './show-instance-page.ts';
import { showStatus } from './status.ts';
import { formatUsage } from './usage.ts';

const VERBS = ['delete', 'launch', 'list', 'quit', 'show-instance-page', 'status'] as const;
type Verb = (typeof VERBS)[number];
const VERB_NAMES: ReadonlySet<string> = new Set(VERBS);

const JSON_FLAG = { json: { type: 'boolean', description: 'Report as one JSON document on stdout' } } as const;
const PORT_FLAG = { port: { type: 'string', description: 'Remote-debugging port' } } as const;
const WORK_FLAGS = {
  branch: { type: 'string', description: 'Branch to derive the profile and port from, in place of git' },
  repo: { type: 'string', description: 'Repository name to derive the profile and port from, in place of git' },
} as const;
const PROFILES_OPERAND = [{ name: 'profiles', description: 'Profile names', optional: true, variadic: true }] as const;

/**
 * Runs thor-chrome on its arguments: reads `--json` and `--help` anywhere, picks the verb, and reports a refusal of
 * the whole invocation in the requested format.
 *
 * `--json` replaces every report and every refusal with one document on stdout, giving a caller that is not a person
 * addressable fields rather than prose. A refusal includes a stable code, which makes each recovery selectable.
 */
export async function runThorChrome(
  args: readonly string[],
  output: CommandOutput,
  deps: ThorChromeDeps = createProcessDeps(),
): Promise<number> {
  // Read --json and --help ahead of any parse, so that a refusal raised by a parse renders in the format that the
  // caller asked for, and --help shows the usage whatever precedes it
  const format: OutputFormat = args.includes('--json') ? 'json' : 'prose';
  const invocation = createInvocation(output.name, deps);
  if (args.includes('--help') || args.includes('-h')) {
    output.stdout.write(formatUsage(output.name, invocation.profilesDir));
    return 0;
  }

  try {
    // serve-proxy runs until the browser exits and reports nothing, so it stays outside the verbs' result pipeline
    const proxyIndex = args.findIndex((argument) => argument !== '--json');
    if (args[proxyIndex] === SERVE_PROXY_VERB) {
      return await runServeProxy(invocation, parseServeProxyArgs(invocation, args.toSpliced(proxyIndex, 1)));
    }
    const { rest, verb } = selectVerb(invocation, args);
    const context = createTextContext(invocation);
    // Report each profile in prose as the verb reaches it; a JSON document waits for the whole result
    const onOutcome: OutcomeObserver | undefined =
      format === 'json' ? undefined : (outcome) => writeTextLines(output, renderOutcomeText(outcome, context));
    const result = await dispatchVerb(invocation, verb, rest, onOutcome);
    if (format === 'json') {
      writeJsonDocument(output, renderResultJson(result));
    } else {
      writeTextLines(output, renderResultText(result, context));
    }
    return deriveExitStatus(result);
  } catch (error) {
    if (!(error instanceof ThorChromeRefusal)) throw error;
    if (format === 'json') {
      const entry = error.profile === undefined ? undefined : resolveProfileEntry(invocation, error.profile.name);
      writeJsonDocument(output, renderRefusalJson(error, entry));
    } else {
      writeTextLines(output, renderRefusalText(error, output.name));
    }
    return error.exitCode;
  }
}

// region | Helpers

/** Returns what the text renderers read besides the result. */
function createTextContext(invocation: Invocation): TextContext {
  const { env, isStdoutTerminal } = invocation.deps;
  return { env, isStdoutTerminal, programName: invocation.programName };
}

/** Parses a verb's arguments and runs it. */
async function dispatchVerb(
  invocation: Invocation,
  verb: Verb,
  args: readonly string[],
  onOutcome: OutcomeObserver | undefined,
): Promise<VerbResult> {
  switch (verb) {
    case 'delete': {
      const { flags, operands } = parseVerbArgs(invocation, verb, args, {
        flags: {
          ...JSON_FLAG,
          all: { type: 'boolean', description: 'Select every profile' },
          derived: { type: 'boolean', description: "Select the working directory's derived profile alone" },
          dryRun: { type: 'boolean', description: 'Report what would be removed' },
          force: { type: 'boolean', description: 'Quit a running profile first' },
          stale: { type: 'boolean', description: 'Select every stale profile' },
        },
        operands: PROFILES_OPERAND,
      });
      const selection = readDeleteSelection(invocation, flags, operands.profiles);
      return deleteProfiles(
        invocation,
        { isDryRun: flags.dryRun, isForce: flags.force, names: operands.profiles, selection },
        onOutcome,
      );
    }
    case 'launch': {
      const { flags, operands } = parseVerbArgs(invocation, verb, args, {
        flags: {
          ...JSON_FLAG,
          ...PORT_FLAG,
          ...WORK_FLAGS,
          allowBackgroundThrottling: { type: 'boolean', description: 'Let Chrome throttle background pages' },
          browser: { type: 'string', description: 'Browser to launch' },
          create: { type: 'boolean', description: 'Permit creating a profile' },
          dryRun: { type: 'boolean', description: 'Print the launch command' },
          headless: { type: 'boolean', description: 'Start the browser without a window' },
          profile: { type: 'string', description: 'Profile to launch' },
        },
        operands: [{ name: 'urls', description: 'Pages to open', optional: true, variadic: true }],
      });
      return launchProfile(invocation, {
        browser: flags.browser,
        isBackgroundThrottlingAllowed: flags.allowBackgroundThrottling,
        isCreate: flags.create,
        isDryRun: flags.dryRun,
        isHeadless: flags.headless,
        port: flags.port,
        profile: flags.profile,
        urls: operands.urls,
        work: { branch: flags.branch, repo: flags.repo },
      });
    }
    case 'list': {
      const { flags, operands } = parseVerbArgs(invocation, verb, args, {
        flags: { ...JSON_FLAG, stale: { type: 'boolean', description: 'List only stale profiles' } },
        operands: PROFILES_OPERAND,
      });
      const [first] = operands.profiles;
      if (first !== undefined) {
        throw refuse(invocation, USAGE_CODE, `list takes no positional arguments (got '${first}')`);
      }
      return listProfiles(invocation, flags.stale);
    }
    case 'quit': {
      const { flags, operands } = parseVerbArgs(invocation, verb, args, {
        flags: {
          ...JSON_FLAG,
          all: { type: 'boolean', description: 'Quit every running profile' },
          idle: { type: 'string', description: 'Quit every browser without a client for this long' },
        },
        operands: PROFILES_OPERAND,
      });
      const [first] = operands.profiles;
      if (flags.all && flags.idle !== undefined) {
        throw refuse(invocation, USAGE_CODE, '--all and --idle each select a different set');
      }
      if (flags.all && first !== undefined) {
        const message = `--all selects every running profile, so it takes no profile name (got '${first}')`;
        throw refuse(invocation, USAGE_CODE, message);
      }
      if (flags.idle !== undefined && first !== undefined) {
        const message = `--idle selects every idle running profile, so it takes no profile name (got '${first}')`;
        throw refuse(invocation, USAGE_CODE, message);
      }
      if (flags.idle !== undefined) return quitIdleProfiles(invocation, flags.idle, onOutcome);
      return quitProfiles(invocation, operands.profiles, flags.all, onOutcome);
    }
    case 'show-instance-page': {
      const { operands } = parseVerbArgs(invocation, verb, args, { flags: JSON_FLAG, operands: PROFILES_OPERAND });
      const [first, second] = operands.profiles;
      if (second !== undefined) {
        const message = `show-instance-page takes one profile name (got '${first ?? ''}' and '${second}')`;
        throw refuse(invocation, USAGE_CODE, message);
      }
      return showInstancePage(invocation, first);
    }
    case 'status': {
      const { flags, operands } = parseVerbArgs(invocation, verb, args, {
        flags: { ...JSON_FLAG, ...PORT_FLAG, ...WORK_FLAGS },
        operands: PROFILES_OPERAND,
      });
      const [first, second] = operands.profiles;
      if (second !== undefined) {
        throw refuse(invocation, USAGE_CODE, `status takes one profile name (got '${first ?? ''}' and '${second}')`);
      }
      return showStatus(invocation, first, flags.port, { branch: flags.branch, repo: flags.repo });
    }
  }
}

/** Reports whether a word names a verb. */
function isVerb(word: string): word is Verb {
  return VERB_NAMES.has(word);
}

/** Parses the arguments of `serve-proxy`, every one of which is required. */
function parseServeProxyArgs(invocation: Invocation, args: readonly string[]): ServeProxyOptions {
  const { flags } = parseVerbArgs(invocation, SERVE_PROXY_VERB, args, {
    flags: {
      ...JSON_FLAG,
      browserPid: { type: 'string', description: "PID of the profile's browser" },
      port: { type: 'string', description: 'Advertised port' },
      profileDir: { type: 'string', description: 'Profile directory' },
    },
    operands: [],
  });
  const { browserPid, port, profileDir } = flags;
  if (browserPid === undefined || port === undefined || profileDir === undefined) {
    throw refuse(invocation, USAGE_CODE, `${SERVE_PROXY_VERB} requires --port, --profile-dir, and --browser-pid`);
  }
  assertValidPort(invocation, port);
  return { browserPid, port, profileDir };
}

/**
 * Parses a verb's arguments, refusing a malformed command line with thor-chrome's own usage message, which a `--json`
 * caller reads as the error's message.
 */
function parseVerbArgs<const S extends FlagSchema, const O extends readonly OperandDefinition[]>(
  invocation: Invocation,
  verb: string,
  args: readonly string[],
  spec: ParseSpec<S, O>,
): ParseResult<S, O> {
  try {
    return parseArgs(args, spec);
  } catch (error) {
    if (!(error instanceof ParseError)) throw error;
    if (error.kind === 'unknown-flag')
      throw refuse(invocation, USAGE_CODE, `unknown option ${error.token} for ${verb}`);
    if (error.kind === 'missing-value') throw refuse(invocation, USAGE_CODE, `${error.token} requires a value`);
    throw refuse(invocation, USAGE_CODE, error.message);
  }
}

/**
 * Returns the set of profiles that a delete acts on, refusing more than one selector, and a selector combined with a
 * profile name.
 */
function readDeleteSelection(
  invocation: Invocation,
  flags: { all: boolean; derived: boolean; stale: boolean },
  names: readonly string[],
): DeleteOptions['selection'] {
  const selectors = (['all', 'derived', 'stale'] as const).filter((selector) => flags[selector]);
  if (selectors.length > 1) {
    const message = `${selectors.map((selector) => `--${selector}`).join(' and ')} each select a different set`;
    throw refuse(invocation, USAGE_CODE, message);
  }
  const [selection = 'profile'] = selectors;
  const [first] = names;
  if (selection !== 'profile' && first !== undefined) {
    const message = `--${selection} selects the profiles to delete, so it takes no profile name (got '${first}')`;
    throw refuse(invocation, USAGE_CODE, message);
  }
  return selection;
}

/**
 * Returns the verb and the arguments that it parses. The first argument other than `--json` names the verb. An option
 * there leaves the whole list to a launch, and so does a URL, which contains a dot, a colon, or a slash; a bare word
 * that names no verb is a mistyped one.
 */
function selectVerb(invocation: Invocation, args: readonly string[]): { rest: string[]; verb: Verb } {
  const index = args.findIndex((argument) => argument !== '--json');
  const word = args[index];
  if (word === undefined || word.startsWith('-') || /[.:/]/.test(word)) return { rest: [...args], verb: 'launch' };
  if (!isVerb(word)) throw refuse(invocation, USAGE_CODE, `unknown command '${word}'`);
  return { rest: args.toSpliced(index, 1), verb: word };
}

/** Writes one JSON document on stdout. */
function writeJsonDocument(output: CommandOutput, value: JsonValue): void {
  output.stdout.write(`${stringifyJson(value)}\n`);
}

/** Writes each line to its stream, in order. */
function writeTextLines(output: CommandOutput, lines: readonly TextLine[]): void {
  for (const { line, stream } of lines) output[stream].write(`${line}\n`);
}

// endregion | Helpers
