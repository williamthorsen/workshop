import { createCli, createTextBuffer, runCli } from '@williamthorsen/toolbelt.cli/candidate';
import type { SecretQuery, WritableSecretStore } from '@williamthorsen/toolbelt.secrets/candidate';

import { USER_CONFIG_PATH, type UserConfigResult } from '../config/readUserConfig.ts';
import type { RunConsumerCli } from '../consumers/runConsumerCli.ts';
import type { ExpiryNotice } from '../expiry-check/buildExpiryNotice.ts';
import type { OnePasswordStore } from '../onepassword/createOnePasswordStore.ts';
import type { RunOp } from '../onepassword/runOp.ts';
import type { DevToolsPage, DevToolsPageOptions } from '../portable/openDevToolsPage.ts';
import { authCommand } from './authCommand.ts';
import { buildQuery, SECRET_FLAGS, SERVICE_OPERAND } from './buildQuery.ts';
import { captureCommand } from './captureCommand.ts';
import { consumerCommand } from './consumerCommand.ts';
import { type AgentEffects, expiryCheckCommand, type ResolvedAgentProgram } from './expiryCheckCommand.ts';
import { issueCommand } from './issueCommand.ts';
import { listCommand } from './listCommand.ts';
import { openSecretWriter, type SecretWriterFlagValues } from './openSecretWriter.ts';
import { METADATA_FLAGS } from './parseMetadataFlags.ts';
import { pushCommand } from './pushCommand.ts';
import { EXIT_NO_RESULT, EXIT_OK, PROGRAM_NAME, reportFailures } from './reportFailures.ts';
import {
  resolveStoreSelection,
  SELECTION_FLAGS,
  type SelectionFlagValues,
  type StoreSelection,
} from './resolveStoreSelection.ts';
import { revokeCommand } from './revokeCommand.ts';
import { rotateCommand } from './rotateCommand.ts';
import { runWithSecrets } from './runWithSecrets.ts';
import { stripOneTrailingNewline } from './stripOneTrailingNewline.ts';

const { defineCommand, defineGroup } = createCli<RunEffects>();

const ROOT = defineGroup({
  summary: 'Store and read secrets in the macOS keychain or a 1Password vault.',
  epilog: `A secret is named by a service and an optional account, so one service can hold a secret per account.

Backends:
  keychain   The macOS keychain, which is the default. An item is local to this Mac: \`security\` offers no
             iCloud Keychain synchronization. Requires macOS.
  1password  A 1Password vault, which the 1Password CLI (\`op\`) reaches as a service account. A secret is one
             item whose title is <service>[:<account>], so a service name cannot contain a colon.
             \`thor-secret auth set\` stores the service account's token. Metadata, consumers, \`list\`,
             \`push\`, and \`expiry-check\` require this backend.

--backend selects the backend for one command. Without it, the user config selects the backend:
~/${USER_CONFIG_PATH}, or the file that --config names. A missing default file selects the keychain.
The config's keys:

  backend: 1password      # or keychain
  1password:
    vault: <vault name>   # required by the 1password backend
  expiry-check:
    lead-days: 14         # the days before an expiry from which \`expiry-check run\` warns

Exit codes:
  0  The command succeeded
  1  No secret is stored under that service and account, or thor-secret hit an internal error
  2  Usage or validation error
  3  The backend could not be reached`,
  commands: {
    auth: authCommand,
    capture: captureCommand,
    consumer: consumerCommand,
    delete: defineCommand({
      summary: 'Remove a secret',
      description: 'Remove a secret, exiting 1 when none is stored.',
      flags: SECRET_FLAGS,
      operands: [SERVICE_OPERAND],
      run: ({ context, flags, operands, stderr }) =>
        reportFailures(stderr, () => {
          const { query, store } = openStore(operands.service, flags, context);
          const removed = store.deleteSecret(query);

          return removed ? EXIT_OK : EXIT_NO_RESULT;
        }),
    }),
    'expiry-check': expiryCheckCommand,
    get: defineCommand({
      summary: 'Print a secret',
      description: `Print a secret, exiting 1 when none is stored. To pass a secret to a command without printing it, use
\`thor-secret run\`.`,
      flags: SECRET_FLAGS,
      operands: [SERVICE_OPERAND],
      run: ({ context, flags, operands, stderr, stdout }) =>
        reportFailures(stderr, () => {
          const { query, store } = openStore(operands.service, flags, context);
          const secret = store.findSecret(query);
          if (secret === undefined) return EXIT_NO_RESULT;

          stdout.write(`${secret}\n`);
          return EXIT_OK;
        }),
    }),
    has: defineCommand({
      summary: 'Report whether a secret is stored, printing nothing',
      description: `Exit 0 when a secret is stored and 1 when none is, printing nothing either way. The secret itself is never
read, so this does not raise a keychain access prompt.`,
      flags: SECRET_FLAGS,
      operands: [SERVICE_OPERAND],
      run: ({ context, flags, operands, stderr }) =>
        reportFailures(stderr, () => {
          const { query, store } = openStore(operands.service, flags, context);
          const stored = store.hasSecret(query);

          return stored ? EXIT_OK : EXIT_NO_RESULT;
        }),
    }),
    issue: issueCommand,
    list: listCommand,
    push: pushCommand,
    revoke: revokeCommand,
    rotate: rotateCommand,
    run: defineCommand({
      summary: 'Run a command with secrets in its environment',
      description: `Run a command with each secret set as an environment variable, then exit with the command's status. A
secret never reaches stdout, stderr, or an argument vector, so a transcript of the session does not record it.`,
      epilog: `Each --env takes NAME=<service>[:<account>] and reads the secret from the backend, as \`get\` does; a service
name that contains a colon cannot be named this way. Each --env-from takes NAME=<command>, runs the command
through the shell, and uses its stdout, without one trailing newline. The producer's stdin is closed, so the
command's stdin stays the command's, and its stderr is discarded, since it may echo the credential; run a failing
producer alone to see its diagnostics.

Every --env is read, in order, before any --env-from runs. A missing secret, a producer that fails or prints
nothing, or a value that contains a NUL byte stops \`run\` before the command starts, with a message that names the
variable and never the value. Pass the command after --, so that its own options are not read as options of
\`run\`.

The command's environment is readable by other processes of the same user, whereas an argument vector is
readable by every local user.

Exit codes:
  The command's own status, once it has run
  2      Usage or validation error
  125    A secret could not be resolved, so the command did not start
  126    The command was found but could not be executed
  127    The command was not found
  128+n  The command was killed by signal n`,
      examples: [
        {
          command: '{invocation} --env JIRA_TOKEN=atlassian-api-token:me@example.com -- ./sync-issues.sh',
          description: 'Pass a stored secret to a script',
        },
        {
          command: "{invocation} --env-from DATABASE_URL='neonctl connection-string preview' -- pnpm test",
          description: 'Pass a credential that a command creates on the spot',
        },
        {
          command: '{invocation} --env TOKEN=api-token --env-from DB=./make-db-url.sh -- node migrate.js --dry-run',
          description: 'Combine both',
        },
      ],
      flags: {
        env: {
          type: 'string',
          description: 'Set NAME to the stored secret of the service and account',
          multiple: true,
          valueHint: 'NAME=service[:account]',
        },
        envFrom: {
          type: 'string',
          description: 'Set NAME to the stdout of a shell command',
          multiple: true,
          valueHint: 'NAME=command',
        },
        ...SELECTION_FLAGS,
      },
      operands: [{ name: 'command', description: 'The command to run, followed by its arguments', variadic: true }],
      run: ({ context, flags, operands, stderr }) =>
        runWithSecrets(operands.command, flags, context, (message) =>
          stderr.write(`${PROGRAM_NAME}: run: ${message}\n`),
        ),
    }),
    set: defineCommand({
      summary: 'Store a secret',
      description: 'Store a secret, replacing one already stored under the same service and account.',
      epilog: `At a terminal the secret is prompted for twice and echoed nowhere; piped, it is read from stdin and one
trailing newline is dropped, since \`echo\` adds one. Either way it is passed to the backend's program on stdin, so
it never enters an argument vector that any local process could read.

On the 1password backend, a secret stored under a new service and account becomes a new API Credential item,
and one stored over an existing item replaces the item's credential and keeps its other fields. --expires sets
the item's own expiry, which the 1Password apps show, --username sets its own username, such as the ID of a key
whose secret is the value, and --issuer, --renewal-url, and --scope set fields of its Metadata section.
--token-label records the label by which the issuer identifies the token, which \`revoke\` matches once a later
\`capture --label\` replaces it; use it for a token stored before its label was recorded. Over an item that
records a token label, a value requires --token-label, which is the recorded label when the value is unchanged;
another label adds the recorded one to the item's \`pending revocation\`, for \`revoke\`, and a label that is
pending leaves it. Metadata that the command does not name is kept. \`set\` changes metadata only together with
a value; edit a field in the 1Password app to change it alone. The metadata options require the 1password
backend.

The rest describes the keychain backend. The stored secret is read back and compared before this command
reports success. Replacing an item that another program created can therefore raise a keychain access prompt,
since verifying the write reads the secret.

A secret can be about 2,000 bytes long. The exact ceiling depends on the service, account, and keychain, which
share one 4,095-byte command line with it; a secret that would not fit is refused rather than stored in part.`,
      examples: [
        {
          command: 'pbpaste | {invocation} github-token --expires 2027-01-15 --issuer GitHub',
          description: 'Store a secret with its expiry and issuer on the 1password backend',
        },
      ],
      flags: {
        ...SECRET_FLAGS,
        ...METADATA_FLAGS,
        tokenLabel: {
          type: 'string',
          description: "Record the label of the issuer's token that holds the value (1password backend only)",
          valueHint: 'label',
        },
      },
      operands: [SERVICE_OPERAND],
      run: ({ context, flags, operands, stderr }) =>
        reportFailures(stderr, () => runSet(operands.service, flags, context)),
    }),
  },
});

/**
 * Runs the `thor-secret` command line, returning what to write and exit with rather than doing either, so that
 * the whole surface is exercisable without a process. A usage error, which includes an empty service name, an
 * abandoned prompt, and a secret that the backend cannot store, is reported through the result with exit 2, and a
 * backend that cannot be reached with exit 3; any other error propagates to the caller.
 */
export async function run(args: readonly string[], effects: RunEffects): Promise<RunResult> {
  const stdout = createTextBuffer();
  const stderr = createTextBuffer();
  const exitCode = await runCli(args, ROOT, {
    name: PROGRAM_NAME,
    context: effects,
    version: () => effects.resolveVersion(),
    stdout,
    stderr,
  });

  return { exitCode, stderr: stderr.text, stdout: stdout.text };
}

/** How a child process ended, or why it never started. */
export type ChildOutcome = ProcessOutcome | { readonly spawnError: 'not-executable' | 'not-found' };

/** How a process that ran ended: with an exit status, or killed by a signal. */
export type ProcessOutcome = { readonly exitCode: number } | { readonly signal: NodeJS.Signals };

/** How a producer ended, with what it wrote to stdout. */
export type ProducerOutcome = ProcessOutcome & { readonly stdout: string };

/** The effects deferred to the entry point, which keeps the runner free of I/O. */
export interface RunEffects {
  /** Drives the expiry check's launchd agent. */
  readonly agent: AgentEffects;
  /** Reads and records when the expiry check last completed on this Mac. */
  readonly checkRecord: { readonly read: () => Date | undefined; readonly write: (time: Date) => void };
  readonly createStore: (selection: StoreSelection) => WritableSecretStore;
  readonly env: NodeJS.ProcessEnv;
  /** Sends a request to an issuer's API, through which `rotate` creates a successor. */
  readonly fetch: typeof globalThis.fetch;
  readonly fileExists: (filePath: string) => boolean;
  readonly homeDir: string;
  readonly isStdinTty: () => boolean;
  /** Returns the current time, from which `list` counts the days left. */
  readonly now: () => Date;
  /** Posts a macOS notification. */
  readonly postNotification: (notice: ExpiryNotice) => Promise<void>;
  /** Reads a secret from the terminal, echoing nothing and asking twice. */
  readonly promptSecret: () => Promise<string>;
  readonly readStdin: () => Promise<string>;
  /** Reads the user config, from the default file when the path is undefined. */
  readonly readUserConfig: (configPath: string | undefined) => UserConfigResult;
  /** Locates the program that the expiry check's agent runs, with what the agent's `PATH` needs. */
  readonly resolveAgentProgram: () => Promise<ResolvedAgentProgram>;
  readonly resolveVersion: () => string;
  /** Runs a command with inherited stdio and the variables added to this process's environment. */
  readonly runChild: (
    command: string,
    args: readonly string[],
    variables: Readonly<Record<string, string>>,
  ) => Promise<ChildOutcome>;
  /** Connects to one page of a browser through its DevTools endpoint, through which `capture` reads a token. */
  readonly openDevToolsPage: (options: DevToolsPageOptions) => Promise<DevToolsPage>;
  /** Opens the 1Password store over the vault, with the metadata and listing that the keychain lacks. */
  readonly openOnePasswordStore: (vault: string) => OnePasswordStore;
  /** Runs `gh` or `vercel`, through which `push` copies a value to a consumer. */
  readonly runConsumerCli: RunConsumerCli;
  /** Runs the 1Password CLI as the service account whose token it is given. */
  readonly runOp: RunOp;
  /** Runs a shell command with stdin closed, capturing stdout and discarding stderr. */
  readonly runProducer: (command: string) => Promise<ProducerOutcome>;
  /** Waits, between reads of a production deployment after a redeploy. */
  readonly sleep: (milliseconds: number) => Promise<void>;
  /** The base URL of Vercel's API. */
  readonly vercelApiUrl: string;
}

/** What the caller should write to each stream and exit with. */
export interface RunResult {
  readonly exitCode: number;
  readonly stderr: string;
  readonly stdout: string;
}

// region | Helpers

/** Resolves the store that the flags select, names the item in it, and opens it. */
function openStore(
  service: string,
  flags: SelectionFlagValues & { readonly account: string | undefined },
  effects: RunEffects,
): { query: SecretQuery; store: WritableSecretStore } {
  const selection = resolveStoreSelection(flags, effects.readUserConfig);
  const query = buildQuery(service, flags.account, selection);

  return { query, store: effects.createStore(selection) };
}

/** Reads the secret to store: from a prompt at a terminal, and otherwise from stdin, without one trailing newline. */
async function readSecret(effects: RunEffects): Promise<string> {
  return effects.isStdinTty() ? await effects.promptSecret() : stripOneTrailingNewline(await effects.readStdin());
}

/**
 * Stores the secret that it is given, with its metadata, prompting at a terminal and reading stdin otherwise. The
 * writer is opened first, so that a refused command or a platform that has no keychain is reported before a secret is
 * typed into this process.
 */
async function runSet(service: string, flags: SecretWriterFlagValues, effects: RunEffects): Promise<number> {
  const writer = openSecretWriter(service, flags, effects, 'set');
  writer.probe();
  writer.write(await readSecret(effects));

  return EXIT_OK;
}

// endregion | Helpers
