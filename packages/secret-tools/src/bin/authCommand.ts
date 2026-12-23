import { type Command, createCli, UsageError, type Writer } from '@williamthorsen/toolbelt.cli/candidate';
import type { WritableSecretStore } from '@williamthorsen/toolbelt.secrets/candidate';

import {
  findTokenSource,
  resolveToken,
  TOKEN_ENV_VARIABLE,
  TOKEN_QUERY,
  type TokenSource,
} from '../onepassword/service-account-token.ts';
import { EXIT_BACKEND, EXIT_NO_RESULT, EXIT_OK, reportFailures } from './reportFailures.ts';
import { SELECTION_FLAGS } from './resolveStoreSelection.ts';
import type { RunEffects } from './run.ts';
import { stripOneTrailingNewline } from './stripOneTrailingNewline.ts';

const { defineCommand } = createCli<RunEffects>();

const SOURCE_DESCRIPTIONS: Record<TokenSource, string> = {
  env: `the ${TOKEN_ENV_VARIABLE} environment variable`,
  keychain: 'the macOS keychain',
};

/**
 * The `auth` command, which stores, removes, and reports the token of the 1Password service account. Its action is
 * an operand rather than a command token, so that its flags are accepted on either side of it.
 */
export const authCommand: Command<RunEffects> = defineCommand({
  summary: "Store, remove, and report the 1Password service account's token",
  description: `Manage the token with which the 1password backend runs \`op\` as a service account. It is stored in the macOS
keychain under the service \`${TOKEN_QUERY.service}\`, with the empty account. The
${TOKEN_ENV_VARIABLE} environment variable, when it is set, supplies the token in place of the keychain.
\`delete\` and \`set\` require macOS.`,
  epilog: `Actions:
  delete  Remove the stored token, exiting 1 if none is stored
  set     Store a token, replacing one already stored
  status  Report which source would supply the token and whether the vault is reachable, printing the token nowhere

At a terminal, \`set\` prompts for the token twice and echoes nothing; piped, it reads stdin and drops one
trailing newline, since \`echo\` adds one.

\`status\` first names the source of the token, probing the keychain for presence rather than reading it, and exits 1
when neither source has one. When the user config names a vault, \`status\` then reads the token and asks 1Password
for the vault through \`op vault get\`, which counts against the service account's request limits. It exits 3 when the
vault cannot be reached, which includes a vault to which the service account has no grant.`,
  flags: { config: SELECTION_FLAGS.config },
  operands: [{ name: 'action', description: 'delete, set, or status', choices: ['delete', 'set', 'status'] }],
  run: ({ context: effects, flags, operands, stderr, stdout }) =>
    reportFailures(stderr, async () => {
      if (operands.action === 'delete') return runDelete(effects, stdout);
      if (operands.action === 'set') return await runSet(effects, stdout);

      return runStatus(effects, flags.config, stdout);
    }),
});

// region | Helpers

/** Opens the default keychain, which holds the token whatever backend the config selects. */
function openKeychain(effects: RunEffects): WritableSecretStore {
  return effects.createStore({ backend: 'keychain', keychain: undefined });
}

/** Returns the first line of what `op` wrote to stderr that is not blank, or a fixed text when it wrote nothing. */
function readFirstLine(stderr: string): string {
  const line = stderr.split('\n').find((candidate) => candidate.trim() !== '');

  return line === undefined ? '`op` exited non-zero and reported nothing.' : line.trim();
}

/** Removes the stored token, reporting through the exit code whether one was there. */
function runDelete(effects: RunEffects, stdout: Writer): number {
  const removed = openKeychain(effects).deleteSecret(TOKEN_QUERY);
  if (!removed) return EXIT_NO_RESULT;

  stdout.write("Removed the service account's token.\n");

  return EXIT_OK;
}

/**
 * Stores a token, read from the terminal without echo or from stdin when the input is piped. The keychain is opened
 * first, so that a platform without a keychain is reported before a token is typed into this process.
 */
async function runSet(effects: RunEffects, stdout: Writer): Promise<number> {
  const keychain = openKeychain(effects);
  const token = effects.isStdinTty()
    ? await effects.promptSecret()
    : stripOneTrailingNewline(await effects.readStdin());

  // The resolver drops a blank token, so storing one would leave an item that `status` reports and `op` cannot use.
  if (token.trim() === '') throw new UsageError('The token is blank. Nothing was stored.');

  keychain.setSecret(TOKEN_QUERY, token);
  stdout.write(`Stored the service account's token under ${TOKEN_QUERY.service}.\n`);

  return EXIT_OK;
}

/** Reports which source would supply the token and, when the config names a vault, whether `op` reaches the vault. */
function runStatus(effects: RunEffects, configPath: string | undefined, stdout: Writer): number {
  const config = effects.readUserConfig(configPath);
  if (!config.ok) throw new UsageError(config.message);

  const source = findTokenSource(effects.env, () => openKeychain(effects));
  if (source === undefined) {
    stdout.write(
      `A token would not be found: ${TOKEN_ENV_VARIABLE} is not set, and the keychain does not hold ${TOKEN_QUERY.service}.\n`,
    );

    return EXIT_NO_RESULT;
  }
  stdout.write(`The token would come from ${SOURCE_DESCRIPTIONS[source]}.\n`);

  const { vault } = config.config;
  if (vault === undefined) {
    stdout.write(`${config.path} does not name a vault, so a vault was not checked.\n`);

    return EXIT_OK;
  }

  const token = resolveToken(effects.env, () => openKeychain(effects));
  // The item can disappear between the probe and the read, and a keychain item can hold only whitespace.
  if (token === undefined || token.trim() === '') {
    stdout.write(`The vault "${vault}" was not checked: The stored token is blank.\n`);

    return EXIT_BACKEND;
  }

  const result = effects.runOp(['vault', 'get', vault, '--format', 'json'], { token });
  if (result.status === 0) {
    stdout.write(`The vault "${vault}" is reachable.\n`);

    return EXIT_OK;
  }
  stdout.write(`The vault "${vault}" is unreachable: ${readFirstLine(result.stderr)}\n`);

  return EXIT_BACKEND;
}

// endregion | Helpers
