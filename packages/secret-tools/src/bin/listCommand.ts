import { type Command, createCli, UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import { findStaleCheckWarning } from './expiryCheckCommand.ts';
import { buildSecretList, renderSecretListJson, renderSecretListText } from './listSecrets.ts';
import { EXIT_OK, reportFailures } from './reportFailures.ts';
import { resolveStoreSelection, SELECTION_FLAGS } from './resolveStoreSelection.ts';
import type { RunEffects } from './run.ts';

const { defineCommand } = createCli<RunEffects>();

/** The `list` command, which prints each secret of the 1Password vault with its expiry and days left. */
export const listCommand: Command<RunEffects> = defineCommand({
  summary: 'List the secrets with their expiry, soonest first',
  description: `Print one row per secret in the vault with its expiry and the days left, soonest first, and the secrets
without an expiry last. Under each row, print one line per consumer with its last push, or \`never\`, and
\`behind\` when it was never pushed or was last pushed a value other than the current value of its field, the
credential or, for a #username consumer, the username. A secret's value is never printed. Requires the 1password
backend. When the expiry check is installed on this Mac and has not completed for more than two days, also warn on
stderr.`,
  epilog: `--json prints each secret with its service, account, expiry (expiresOn, as YYYY-MM-DD), days left
(daysLeft, negative once expired), issuer, renewal URL, and scope, each null when unset, and its consumers, each
with its address, its last push (pushedAt, as YYYY-MM-DDTHH:MM:SSZ, null when never pushed), and behind.

\`list\` reads every item of the vault, so it makes one request to 1Password to list the vault and two for each
secret, which count against the service account's limits.`,
  examples: [
    { command: '{invocation} --expiring 30', description: 'Show the secrets that expire within 30 days' },
    { command: '{invocation} --json', description: 'Print every secret with its metadata as JSON' },
  ],
  flags: {
    expiring: {
      type: 'string',
      description: 'Show only the secrets that expire within this many days, including the expired ones',
      valueHint: 'days',
    },
    json: { type: 'boolean', description: 'Print the result as JSON on stdout' },
    ...SELECTION_FLAGS,
  },
  run: ({ context, flags, stderr, stdout }) =>
    reportFailures(stderr, () => {
      const expiringWithin = parseExpiringDays(flags.expiring);
      const selection = resolveStoreSelection(flags, context.readUserConfig);
      if (selection.backend !== '1password') {
        throw new UsageError(
          '`list` requires the 1password backend. Select it with --backend 1password or in the config.',
        );
      }
      const records = context.openOnePasswordStore(selection.vault).listSecrets();
      const result = buildSecretList(records, context.now(), expiringWithin);

      stdout.write(
        flags.json
          ? renderSecretListJson(result)
          : renderSecretListText(result, { expiringWithin, vault: selection.vault }),
      );
      const staleCheckWarning = findStaleCheckWarning(context);
      if (staleCheckWarning !== undefined) stderr.write(staleCheckWarning);
      return EXIT_OK;
    }),
});

// region | Helpers

/** Parses the value of `--expiring`, which is a count of days. */
function parseExpiringDays(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value))
    throw new UsageError(`--expiring accepts a whole number of days, such as 30, not "${value}".`);

  return Number(value);
}

// endregion | Helpers
