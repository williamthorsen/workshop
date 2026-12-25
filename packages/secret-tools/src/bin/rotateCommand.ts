import { type Command, createCli, UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import { createIssuerRoutes } from '../issuers/createIssuerRoutes.ts';
import { buildQuery, SECRET_FLAGS, SERVICE_OPERAND } from './buildQuery.ts';
import { renderRotateJson, renderRotateText } from './renderRotateResult.ts';
import { PROGRAM_NAME, reportFailures } from './reportFailures.ts';
import { parseSecretAddress } from './resolveCreatingSecret.ts';
import { resolveStoreSelection } from './resolveStoreSelection.ts';
import { rotateSecret } from './rotateSecret.ts';
import type { RunEffects } from './run.ts';

const { defineCommand } = createCli<RunEffects>();

/** The `rotate` command, which replaces a secret with a successor that its issuer's API creates. */
export const rotateCommand: Command<RunEffects> = defineCommand({
  summary: "Replace a secret with a successor that its issuer's API creates",
  description: `Create the successor of a stored token through its issuer's API, store it with its expiry, push each
consumer its field, the new token or, for a #username consumer, the item's username, and redeploy each Vercel
project that consumes it, so that the new value takes effect. The old token is left valid, and its ID is added to
the IDs that the item records as pending revocation, for \`${PROGRAM_NAME} revoke --confirm <id>\` to revoke once
the developer confirms. While a consumer is behind a value that its field holds, such as after a rotation that
stopped once the successor was stored, or for a consumer just added, \`rotate\` resumes instead: it proves the
stored value, pushes it to every consumer, and redeploys, without creating a successor. Requires the 1password
backend.`,
  epilog: `Issuers:
  Vercel  The secret's issuer metadata names Vercel. The successor takes the old token's name, scope (the
          account, a team, or one project), and lifetime, counted from now; a scope that it cannot copy is
          refused rather than widened. A token with the Full Account scope authenticates the creation: the
          secret itself, the secret that --with names, or the one recorded by an earlier --with.
  AWS SES The secret's issuer metadata names AWS SES. The item stores an IAM user's access key: its secret as the
          value and its ID as the username. The item's Settings section names the \`aws\` profile and region with
          which every step runs, the IAM user, the From address, and optionally the SES identity (default: the
          From address's domain). A new key is created on the user, and the stored one is recorded as pending
          revocation; --with does not apply. The rotation is refused while the user holds a key that the item
          neither stores nor records as pending, or holds two keys, the most that IAM allows. The proof sends
          from the From address to SES's mailbox simulator, retried while the key propagates, and requires a
          send from another address on the identity to be refused.

An issuer without a route stops before any change and names the page at which to create the successor in a
browser, to store with \`${PROGRAM_NAME} capture\`. Record a secret's issuer with \`${PROGRAM_NAME} set --issuer\`.

The new token is created only once every read and check has passed. A token that cannot be stored is deleted, so
that a failed rotation leaves the old value in force. A route that proves its successor does so after the store
and before any push; a failed proof restores the item's previous value and metadata, then deletes the successor,
and a successor whose restore fails is kept and named; a failed proof in a resume changes nothing. Vercel's route
does not have a proof. Each Vercel project is redeployed once, after its variables are pushed, and is reported as
serving once its production domains serve the new deployment. Neither token's value reaches an argument or any
output.

--dry-run runs every read and check, including each Vercel consumer's \`vercel env ls\` check, but not the proof,
and creates, stores, pushes, and redeploys nothing. --json prints the secret, whether the run resumed, the issuer,
the creating secret, the new token's ID and expiry, whether it was stored, its proof (\`proved\`, \`failed\`, or
\`null\` without one), each consumer's outcome, each project's redeploy, the token pending revocation, and the step
at which a failure stopped the rotation.

Exit codes:
  0  The successor, or in a resume the stored value, is pushed and serving, or would be under --dry-run
  1  The secret is not stored, its issuer has no route, the creating token cannot create the successor, the
     proof failed, or a consumer, a redeploy, or a production check failed
  2  Usage or validation error
  3  1Password or the issuer could not be reached, the issuer did not accept the creating token, or a failed
     proof's restore failed`,
  examples: [
    { command: '{invocation} vercel-deploy-token --with vercel-admin-token', description: 'Rotate a team token' },
    { command: '{invocation} vercel-deploy-token --dry-run', description: 'Run the checks and change nothing' },
  ],
  flags: {
    ...SECRET_FLAGS,
    dryRun: { type: 'boolean', description: 'Run the checks and change nothing', short: 'n' },
    json: { type: 'boolean', description: 'Print the result as JSON on stdout' },
    with: {
      type: 'string',
      description: 'Authenticate the creation with this stored secret, and record it on the item',
      valueHint: 'service[:account]',
    },
  },
  operands: [SERVICE_OPERAND],
  run: ({ context, flags, operands, stderr, stdout }) =>
    reportFailures(stderr, async () => {
      const selection = resolveStoreSelection(flags, context.readUserConfig);
      if (selection.backend !== '1password') {
        throw new UsageError(
          '`rotate` requires the 1password backend. Select it with --backend 1password or in the config.',
        );
      }
      const query = buildQuery(operands.service, flags.account, selection);
      const withQuery = flags.with === undefined ? undefined : parseSecretAddress(flags.with, selection);
      const store = context.openOnePasswordStore(selection.vault);
      const outcome = await rotateSecret({
        routes: createIssuerRoutes({ env: context.env, fetch: context.fetch, vercelApiUrl: context.vercelApiUrl }),
        dryRun: flags.dryRun,
        effects: context,
        query,
        selection,
        store,
        withQuery,
      });

      if (outcome.kind === 'stopped') {
        stderr.write(`${PROGRAM_NAME}: rotate: ${outcome.message}\n`);
        return outcome.exitCode;
      }

      const { report } = outcome;
      stdout.write(flags.json ? renderRotateJson(report) : renderRotateText(report));
      for (const note of outcome.notes) stderr.write(`${PROGRAM_NAME}: rotate: ${note}\n`);

      return outcome.exitCode;
    }),
});
