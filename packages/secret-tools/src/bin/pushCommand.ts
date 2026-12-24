import { type Command, createCli, UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import { formatConsumerForms } from '../consumers/parseConsumerAddress.ts';
import { pushToConsumer } from '../consumers/pushToConsumer.ts';
import { buildItemTitle } from '../onepassword/buildItemTitle.ts';
import { buildQuery, SECRET_FLAGS, SERVICE_OPERAND } from './buildQuery.ts';
import { renderPushJson, renderPushText } from './renderPushResult.ts';
import { EXIT_BACKEND, EXIT_NO_RESULT, EXIT_OK, PROGRAM_NAME, reportFailures } from './reportFailures.ts';
import { resolveStoreSelection } from './resolveStoreSelection.ts';
import type { RunEffects } from './run.ts';

const { defineCommand } = createCli<RunEffects>();

/** The `push` command, which copies to every consumer that a secret's item records the field that it receives. */
export const pushCommand: Command<RunEffects> = defineCommand({
  summary: 'Copy a secret to every recorded consumer',
  description: `Copy a secret's value to each of its consumers in turn, or the item's username to a consumer whose
address ends in #username, print one line per consumer with its outcome, and record each successful push, so that
\`list\` no longer shows that consumer as behind. A consumer that fails, such as a #username consumer of an item
without a username, does not stop the others. The value is never printed. Requires the 1password backend.`,
  epilog: `Consumers:
${formatConsumerForms('  ')}

A GitHub consumer is set with \`gh secret set\`. A Vercel consumer is set with \`vercel env add --sensitive
--force\` for Production and Preview, after \`vercel env ls\` shows that one write can replace its value, and is
listed again to confirm the write; a variable with entries that one write cannot replace fails, naming them and
the \`vercel env rm\` commands that clear them. A Vercel push does not redeploy, so a running deployment keeps the
old value until the project is next deployed; \`thor-secret rotate\` redeploys after its pushes.
Requires gh and vercel on PATH, each logged in, for the consumers of their type. The value reaches each program
on stdin, never in an argument.

--dry-run reads the secret and runs each Vercel consumer's \`vercel env ls\` check, and writes nothing. --json
prints the secret, each consumer's address, status (pushed, would-push, or failed), pushedAt, and detail, and
whether the pushes were recorded.

A push that records makes 9 requests to 1Password, one that pushes nothing makes 3, and one on a secret that is
not stored makes 1. They count against the service account's limits.

Exit codes:
  0  Every consumer was pushed, or would be under --dry-run
  1  A consumer failed, or the secret is not stored
  2  Usage or validation error
  3  1Password could not be reached, or the pushes were made but not recorded`,
  examples: [
    { command: '{invocation} npm-token', description: 'Push a secret to every consumer that it records' },
    { command: '{invocation} database-url --dry-run', description: 'Check the consumers without writing to them' },
  ],
  flags: {
    ...SECRET_FLAGS,
    dryRun: { type: 'boolean', description: 'Run the checks and write nothing', short: 'n' },
    json: { type: 'boolean', description: 'Print the result as JSON on stdout' },
  },
  operands: [SERVICE_OPERAND],
  run: ({ context, flags, operands, stderr, stdout }) =>
    reportFailures(stderr, () => {
      const selection = resolveStoreSelection(flags, context.readUserConfig);
      if (selection.backend !== '1password') {
        throw new UsageError(
          '`push` requires the 1password backend. Select it with --backend 1password or in the config.',
        );
      }
      const query = buildQuery(operands.service, flags.account, selection);
      const secret = buildItemTitle(query);
      const dryRun = flags.dryRun;
      const result = context
        .openOnePasswordStore(selection.vault)
        .pushToConsumers(query, (consumers) =>
          consumers.map(({ address, value }) =>
            pushToConsumer(address, value, { dryRun, now: context.now, runCli: context.runConsumerCli }),
          ),
        );

      if (result === 'missing') {
        stderr.write(`${PROGRAM_NAME}: push: The secret "${secret}" is not stored.\n`);
        return EXIT_NO_RESULT;
      }

      const { outcomes, recordFailure } = result;
      const report = {
        consumers: outcomes,
        dryRun,
        recorded: recordFailure === undefined && outcomes.some(({ status }) => status === 'pushed'),
        secret,
      };
      stdout.write(flags.json ? renderPushJson(report) : renderPushText(report));
      if (outcomes.length === 0) {
        stderr.write(
          `${PROGRAM_NAME}: push: "${secret}" has no consumers; add one with ${PROGRAM_NAME} consumer add\n`,
        );
      }
      if (recordFailure !== undefined) {
        stderr.write(`${PROGRAM_NAME}: push: the pushes were not recorded: ${recordFailure}\n`);
        return EXIT_BACKEND;
      }

      return outcomes.some(({ status }) => status === 'failed') ? EXIT_NO_RESULT : EXIT_OK;
    }),
});
