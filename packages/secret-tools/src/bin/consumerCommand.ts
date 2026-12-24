import { type Command, createCli, UsageError, type Writer } from '@williamthorsen/toolbelt.cli/candidate';

import { formatConsumerForms, parseConsumerAddress } from '../consumers/parseConsumerAddress.ts';
import { buildItemTitle } from '../onepassword/buildItemTitle.ts';
import { buildQuery, SECRET_FLAGS, SERVICE_OPERAND } from './buildQuery.ts';
import { EXIT_NO_RESULT, EXIT_OK, PROGRAM_NAME, reportFailures } from './reportFailures.ts';
import { resolveStoreSelection } from './resolveStoreSelection.ts';
import type { RunEffects } from './run.ts';

const { defineCommand } = createCli<RunEffects>();

/**
 * The `consumer` command, which adds a place to which a secret's value is copied, or removes one. Its action is an
 * operand rather than a command token, so that its flags are accepted on either side of it.
 */
export const consumerCommand: Command<RunEffects> = defineCommand({
  summary: "Add or remove a place to which a secret's value is copied",
  description: `Record a consumer of a secret, a place to which its value is copied, or remove one. A consumer receives
the item's credential, or its username when the address ends in #username. \`push\` copies each consumer its field,
and \`list\` shows each consumer with its last push and whether it is behind that field's current value. Requires
the 1password backend.`,
  epilog: `Actions:
  add     Record the consumer; one already recorded is kept with its last push
  remove  Remove the consumer, exiting 1 if the secret does not have it

A consumer is addressed in one of these forms:
${formatConsumerForms('  ')}

\`remove\` takes the address as \`list\` shows it, so it also removes a consumer that was added or renamed in the
1Password app. Both actions exit 1 when the secret is not stored, and print nothing when they succeed.

An action that changes the item makes 7 requests to 1Password, one that changes nothing makes 3, and one on a
secret that is not stored makes 1. They count against the service account's limits.`,
  examples: [
    {
      command: '{invocation} add npm-token github:williamthorsen/workshop/NPM_TOKEN',
      description: "Record a repository's Actions secret as a consumer",
    },
    {
      command: '{invocation} add ses-key vercel:my-team/web-app/SES_ACCESS_KEY_ID#username',
      description: "Record a variable that receives the item's username",
    },
    {
      command: '{invocation} remove database-url vercel:my-team/web-app/DATABASE_URL',
      description: "Remove a project's environment variable",
    },
  ],
  flags: SECRET_FLAGS,
  operands: [
    { name: 'action', description: 'add or remove', choices: ['add', 'remove'] },
    SERVICE_OPERAND,
    { name: 'consumer', description: "The consumer's address" },
  ],
  run: ({ context, flags, operands, stderr }) =>
    reportFailures(stderr, () => {
      const { action, consumer: address, service } = operands;
      // Refuse a bad address before the store opens, so that it costs no request.
      if (action === 'add') parseConsumerAddress(address);

      const selection = resolveStoreSelection(flags, context.readUserConfig);
      if (selection.backend !== '1password') {
        throw new UsageError(
          '`consumer` requires the 1password backend. Select it with --backend 1password or in the config.',
        );
      }
      const query = buildQuery(service, flags.account, selection);
      const store = context.openOnePasswordStore(selection.vault);
      const outcome = action === 'add' ? store.addConsumer(query, address) : store.removeConsumer(query, address);

      const title = buildItemTitle(query);
      if (outcome === 'missing') return reportNoResult(stderr, `The secret "${title}" is not stored.`);
      if (outcome === 'absent') return reportNoResult(stderr, `"${address}" is not a consumer of "${title}".`);

      return EXIT_OK;
    }),
});

// region | Helpers

/** Writes the message that explains an exit 1, returning that status. */
function reportNoResult(stderr: Writer, message: string): number {
  stderr.write(`${PROGRAM_NAME}: consumer: ${message}\n`);

  return EXIT_NO_RESULT;
}

// endregion | Helpers
