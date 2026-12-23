import type { AgentSpec, AgentState, InstallOutcome, UninstallOutcome } from '@williamthorsen/launchd-agent';
import { serializeReadout } from '@williamthorsen/readout';
import { CliError, createCli, type Group, UsageError, type Writer } from '@williamthorsen/toolbelt.cli/candidate';
import { describeError } from '@williamthorsen/toolbelt.errors';

import { AGENT_LABEL, type AgentProgram, buildAgentSpec, findLogDir } from '../expiry-check/buildAgentSpec.ts';
import { buildExpiryNotice, buildFailureNotice, selectDueSecrets } from '../expiry-check/buildExpiryNotice.ts';
import { isCheckStale } from '../expiry-check/checkRecord.ts';
import { buildSecretList } from './listSecrets.ts';
import { EXIT_NO_RESULT, EXIT_OK, PROGRAM_NAME, reportFailures } from './reportFailures.ts';
import { resolveStoreSelection, SELECTION_FLAGS } from './resolveStoreSelection.ts';
import type { RunEffects } from './run.ts';

const { defineCommand, defineGroup } = createCli<RunEffects>();

/** The flags of every `expiry-check` subcommand: the config, which the agent's `run` also receives. */
const CONFIG_FLAG = { config: SELECTION_FLAGS.config } as const;

/** The effects through which the `expiry-check` commands drive the launchd agent. */
export interface AgentEffects {
  readonly findPlistPath: (label: string) => string;
  readonly install: (spec: AgentSpec) => Promise<InstallOutcome>;
  /** Reads the installed plist's `ProgramArguments`, or `undefined` when the plist does not exist. */
  readonly readProgram: (label: string) => Promise<readonly string[] | undefined>;
  readonly readState: (label: string) => Promise<AgentState>;
  readonly uninstall: (label: string) => Promise<UninstallOutcome>;
}

/** What `status` reports. */
export interface CheckStatus {
  /** Whether the agent is installed, each program exists, and the check is not stale. */
  readonly healthy: boolean;
  readonly installed: boolean;
  readonly label: string;
  /** The time of the last completed check, as `YYYY-MM-DDTHH:MM:SSZ`, or `null` when it never completed. */
  readonly lastCompletedAt: string | null;
  /** The agent's last exit code, or `null` when it has not exited since launchd loaded it. */
  readonly lastExitCode: number | null;
  readonly leadDays: number;
  readonly loaded: boolean;
  readonly logDir: string;
  readonly plistPath: string;
  /** The program that the installed agent runs, or `null` when it is not installed. */
  readonly program: {
    readonly kind: AgentProgram['kind'];
    readonly paths: readonly { readonly exists: boolean; readonly path: string }[];
  } | null;
  readonly stale: boolean;
}

/** The `expiry-check` group, which installs, runs, inspects, and removes the daily check of expiring secrets. */
export const expiryCheckCommand: Group<RunEffects> = defineGroup({
  summary: 'Warn ahead of an expiry through a scheduled check',
  epilog: `\`install\` places a launchd agent that runs \`thor-secret expiry-check run\` at load, which includes each
login, and daily at 09:00; launchd runs a time that the Mac slept through at the next wake. \`run\` posts one
macOS notification that names each secret due a warning, on the days that \`thor-secret expiry-check run --help\`
states. The config's expiry-check.lead-days sets the lead time (default: 14). A check that fails posts a
notification that names the failure. The check requires the 1password backend.

After each completed check, \`run\` records the time on this Mac, and \`list\` and \`status\` warn when the agent is
installed and the check has not completed for more than two days, as when the program that the agent runs has
moved.`,
  examples: [
    { command: '{invocation} install', description: 'Install the daily check on this Mac' },
    { command: '{invocation} status', description: 'Report whether the check is installed and completes' },
  ],
  commands: {
    install: defineCommand({
      summary: 'Install the daily check on this Mac',
      description: `Install the launchd agent ${AGENT_LABEL}, replacing one installed earlier, so that it runs
\`expiry-check run\` at load and daily at 09:00. Requires the 1password backend.`,
      epilog: `The agent runs the \`thor-secret\` on PATH when that program runs this installation, which keeps its path
across upgrades, and this installation's script otherwise. It runs with the directory of the Node that ran
\`install\` first on its PATH, so run \`install\` again after that Node is removed; \`status\` reports a program that
no longer exists. Installing changes nothing when the agent is already current.`,
      examples: [{ command: '{invocation}', description: 'Install the check' }],
      flags: CONFIG_FLAG,
      run: ({ context, flags, stderr, stdout }) =>
        reportFailures(stderr, async () => {
          resolveCheckSetup(flags.config, context);
          const { homebrewBin, nodePath, program } = await context.resolveAgentProgram();
          const spec = buildAgentSpec({
            configPath: flags.config,
            homeDir: context.homeDir,
            homebrewBin,
            nodePath,
            program,
          });
          const { changed } = await runAgentStep('install', () => context.agent.install(spec));

          stdout.write(
            changed
              ? `installed ${AGENT_LABEL}: runs at load and daily at 09:00\n`
              : `${AGENT_LABEL} is already installed and current\n`,
          );
          if (program.kind === 'script') {
            stderr.write(
              `${PROGRAM_NAME}: expiry-check install: the agent runs ${program.path}, which a reinstall of thor-secret can move; run install again after one\n`,
            );
          }
          return EXIT_OK;
        }),
    }),
    run: defineCommand({
      summary: 'Post a notification that names each secret due a warning today',
      description: `Read every secret of the vault, then post one macOS notification that names each secret due a warning
today, or post nothing when none is due. A failure posts a notification that names it. This is what the
installed agent runs.`,
      epilog: `A secret is due a warning on the days when its days left equal the lead time, 7, or 1, and on every day
from its expiry on; a day above the lead time is skipped. The config's expiry-check.lead-days sets the lead time
(default: 14).

\`run\` reads every item of the vault, as \`list\` does, so it makes one request to 1Password to list the vault
and two for each secret.`,
      examples: [{ command: '{invocation} --dry-run', description: 'Print the notification that today would post' }],
      flags: {
        ...CONFIG_FLAG,
        dryRun: { type: 'boolean', description: 'Print the notification and post nothing', short: 'n' },
      },
      run: ({ context, flags, stderr, stdout }) =>
        reportFailures(stderr, async () => {
          try {
            const { leadDays, vault } = resolveCheckSetup(flags.config, context);
            const records = context.openOnePasswordStore(vault).listSecrets();
            const notice = buildExpiryNotice(
              selectDueSecrets(buildSecretList(records, context.now(), leadDays), leadDays),
            );

            if (flags.dryRun) {
              stdout.write(
                notice === undefined
                  ? `${NOTHING_DUE}; nothing would be posted\n`
                  : `would post: ${notice.title}\n  ${notice.body}\n`,
              );
              return EXIT_OK;
            }

            if (notice !== undefined) await postNotice(context, notice);
            context.checkRecord.write(context.now());
            stdout.write(notice === undefined ? `${NOTHING_DUE}\n` : `posted: ${notice.title}\n`);
            return EXIT_OK;
          } catch (error) {
            if (!flags.dryRun) await postFailureNotice(context, error, stderr);
            throw error;
          }
        }),
    }),
    status: defineCommand({
      summary: 'Report whether the check is installed, runs, and completes',
      description: `Print the agent's plist, whether launchd holds it and its last exit code, whether each program that it
runs exists, when the check last completed, the lead time, and the log directory. Exit 0 when the agent is
installed, its programs exist, and the check completed within two days, and 1 otherwise.`,
      epilog: '--json prints the same result as one object.',
      examples: [{ command: '{invocation} --json', description: 'Print the status as JSON' }],
      flags: { ...CONFIG_FLAG, json: { type: 'boolean', description: 'Print the result as JSON on stdout' } },
      run: async ({ context, flags, stdout }) => {
        const result = await readCheckStatus(context, flags.config);

        stdout.write(flags.json ? `${serializeReadout({ data: result, sensitive: [] })}\n` : renderCheckStatus(result));
        return result.healthy ? EXIT_OK : EXIT_NO_RESULT;
      },
    }),
    uninstall: defineCommand({
      summary: 'Remove the daily check from this Mac',
      description: `Boot out the launchd agent ${AGENT_LABEL} and remove its plist. The record of the last completed
check stays.`,
      examples: [{ command: '{invocation}', description: 'Remove the check' }],
      run: async ({ context, stdout }) => {
        const wasInstalled = context.fileExists(context.agent.findPlistPath(AGENT_LABEL));
        const { wasLoaded } = await runAgentStep('uninstall', () => context.agent.uninstall(AGENT_LABEL));

        stdout.write(wasInstalled || wasLoaded ? `removed ${AGENT_LABEL}\n` : `${AGENT_LABEL} is not installed\n`);
        return EXIT_OK;
      },
    }),
  },
});

/**
 * Returns the warning that `list` writes when the agent is installed on this Mac and the check has not completed for
 * more than two days, or `undefined` otherwise.
 */
export function findStaleCheckWarning(context: RunEffects): string | undefined {
  if (!context.fileExists(context.agent.findPlistPath(AGENT_LABEL))) return undefined;

  const lastCompleted = context.checkRecord.read();
  if (!isCheckStale(lastCompleted, context.now())) return undefined;

  return `${PROGRAM_NAME}: the expiry check last completed ${formatTime(lastCompleted) ?? 'never'}; run thor-secret expiry-check status\n`;
}

/** The program for the agent, with the Node and Homebrew directories that the agent's `PATH` needs. */
export interface ResolvedAgentProgram {
  readonly homebrewBin: string | undefined;
  readonly nodePath: string;
  readonly program: AgentProgram;
}

// region | Helpers

const NOTHING_DUE = 'no secret is due a warning today';

/** Describes the program of an installed agent: the arguments before `expiry-check`, each with whether it exists. */
function describeProgram(
  programArguments: readonly string[],
  context: RunEffects,
): NonNullable<CheckStatus['program']> {
  const commandEnd = programArguments.indexOf('expiry-check');
  const command = commandEnd === -1 ? programArguments : programArguments.slice(0, commandEnd);

  return {
    kind: command.length === 1 ? 'shim' : 'script',
    paths: command.map((programPath) => ({ exists: context.fileExists(programPath), path: programPath })),
  };
}

/** Formats a time as `YYYY-MM-DDTHH:MM:SSZ`, or returns `undefined` for an absent one. */
function formatTime(time: Date | undefined): string | undefined {
  return time?.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** Posts the notice of a failed check, writing a failure to post to stderr so that the check's own error stands. */
async function postFailureNotice(context: RunEffects, error: unknown, stderr: Writer): Promise<void> {
  try {
    await context.postNotification(buildFailureNotice(describeError(error)));
  } catch (postError) {
    stderr.write(`${PROGRAM_NAME}: expiry-check run: ${describeError(postError)}\n`);
  }
}

/** Posts a notice, reporting a failure to post as an error of the command rather than an internal one. */
async function postNotice(context: RunEffects, notice: Parameters<RunEffects['postNotification']>[0]): Promise<void> {
  try {
    await context.postNotification(notice);
  } catch (error) {
    throw new CliError(`expiry-check run: ${describeError(error)}`, { cause: error });
  }
}

/** Reads what `status` reports from the agent, the plist, the check record, and the config. */
async function readCheckStatus(context: RunEffects, configPath: string | undefined): Promise<CheckStatus> {
  const config = context.readUserConfig(configPath);
  if (!config.ok) throw new UsageError(config.message);

  const plistPath = context.agent.findPlistPath(AGENT_LABEL);
  const programArguments = await runAgentStep('status', () => context.agent.readProgram(AGENT_LABEL));
  const state = await runAgentStep('status', () => context.agent.readState(AGENT_LABEL));
  const lastCompleted = context.checkRecord.read();
  const stale = isCheckStale(lastCompleted, context.now());
  const program = programArguments === undefined ? null : describeProgram(programArguments, context);

  return {
    healthy: program !== null && program.paths.every(({ exists }) => exists) && !stale,
    installed: programArguments !== undefined,
    label: AGENT_LABEL,
    lastCompletedAt: formatTime(lastCompleted) ?? null,
    lastExitCode: state.loaded ? (state.lastExitCode ?? null) : null,
    leadDays: config.config.leadDays,
    loaded: state.loaded,
    logDir: findLogDir(context.homeDir),
    plistPath,
    program,
    stale,
  };
}

/** Renders the status as lines of labelled values, followed by the step that a problem calls for. */
function renderCheckStatus(status: CheckStatus): string {
  if (!status.installed) {
    return `${status.label} is not installed; run thor-secret expiry-check install\n`;
  }

  const programLines = (status.program?.paths ?? []).map(
    ({ exists, path }) => `program      ${path} (${exists ? 'exists' : 'missing'})`,
  );
  const lines = [
    `agent        ${status.label}`,
    `plist        ${status.plistPath}`,
    `loaded       ${status.loaded ? `yes${status.lastExitCode === null ? '' : `, last exit code ${status.lastExitCode}`}` : 'no'}`,
    ...programLines,
    `runs         ${status.program?.kind === 'shim' ? 'the thor-secret on PATH' : 'a script of this installation'}`,
    `last check   ${status.lastCompletedAt ?? 'never'}${status.stale ? ' (stale)' : ''}`,
    `lead time    ${status.leadDays} days`,
    `logs         ${status.logDir}`,
  ];
  if (status.program?.paths.some(({ exists }) => !exists)) {
    lines.push('A program of the agent is missing; run thor-secret expiry-check install.');
  } else if (status.stale) {
    lines.push(`The check has not completed for more than two days; read the logs in ${status.logDir}.`);
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Resolves the vault and the lead time of the check, which requires the 1password backend that the config selects.
 */
function resolveCheckSetup(configPath: string | undefined, context: RunEffects): { leadDays: number; vault: string } {
  const config = context.readUserConfig(configPath);
  if (!config.ok) throw new UsageError(config.message);

  const selection = resolveStoreSelection(
    { backend: undefined, config: configPath, keychain: undefined },
    () => config,
  );
  if (selection.backend !== '1password') {
    throw new UsageError('The expiry check requires the 1password backend. Select it in the config.');
  }

  return { leadDays: config.config.leadDays, vault: selection.vault };
}

/** Runs a step against launchd, reporting a failure as an error of the subcommand rather than an internal one. */
async function runAgentStep<T>(subcommand: string, step: () => Promise<T>): Promise<T> {
  try {
    return await step();
  } catch (error) {
    throw new CliError(`expiry-check ${subcommand}: ${describeError(error)}`, { cause: error });
  }
}

// endregion | Helpers
