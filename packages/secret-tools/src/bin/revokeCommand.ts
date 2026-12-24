import { type Command, createCli, UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import { createVercelTokenApi } from '../issuers/vercelTokens.ts';
import { buildQuery, SECRET_FLAGS, SERVICE_OPERAND } from './buildQuery.ts';
import { renderRevokeJson, renderRevokeText } from './renderRevokeResult.ts';
import { PROGRAM_NAME, reportFailures } from './reportFailures.ts';
import { resolveStoreSelection } from './resolveStoreSelection.ts';
import { revokeSecret } from './revokeSecret.ts';
import { parseSecretAddress } from './rotateSecret.ts';
import type { RunEffects } from './run.ts';

const { defineCommand } = createCli<RunEffects>();

/** The `revoke` command, which revokes a token that a rotation replaced, once the developer confirms it. */
export const revokeCommand: Command<RunEffects> = defineCommand({
  summary: 'Revoke a token that a rotation replaced, once it is confirmed',
  description: `List the tokens that a secret's item records as pending revocation, with what the issuer reports of
each, and change nothing. With --confirm <id>, revoke that one token at its issuer and remove it from the item. An
agent passes --confirm only after the developer confirms the revocation. Requires the 1password backend.`,
  epilog: `Issuers:
  Vercel  The token is deleted through Vercel's API, authenticated as \`${PROGRAM_NAME} rotate\` is: by the secret
          that --with names, the one recorded by an earlier --with, or the secret itself. The listing shows
          each token's name, creation date, expiry, and last use.

--confirm takes a token ID that \`${PROGRAM_NAME} rotate\` reported and recorded, never a token's value, and revokes
only an ID that the item records as pending revocation. It refuses while a consumer of the secret is behind its
current value, since that consumer may still use the old token, and refuses a token that matches the current
value. A token that the issuer no longer lists is removed from the item without a request to revoke it.

An issuer without a route stops before any request and names the page at which to revoke the token by hand. A
token's value never reaches an argument or any output.

--json prints the secret, the issuer, the creating secret, the confirmed ID, each pending token (its ID, status,
name, and dates), each consumer that is behind, whether the item was updated, and the step at which a failure
stopped the revocation.

Exit codes:
  0  The pending tokens are listed, or the confirmed token is revoked and removed from the item
  1  The secret is not stored, nothing is pending, the ID is not pending, the issuer has no route, a consumer is
     behind, the creating secret is not stored, or the issuer refused the request
  2  Usage or validation error
  3  1Password or Vercel could not be reached, Vercel did not accept the creating token, or the revoked token
     could not be removed from the item`,
  examples: [
    { command: '{invocation} vercel-deploy-token', description: 'List the tokens pending revocation' },
    {
      command: '{invocation} vercel-deploy-token --confirm tok_8Qa1',
      description: 'Revoke one of them, once the developer confirms',
    },
  ],
  flags: {
    ...SECRET_FLAGS,
    confirm: {
      type: 'string',
      description: 'Revoke the pending token with this ID',
      valueHint: 'id',
    },
    json: { type: 'boolean', description: 'Print the result as JSON on stdout' },
    with: {
      type: 'string',
      description: 'Authenticate the requests to the issuer with this stored secret',
      valueHint: 'service[:account]',
    },
  },
  operands: [SERVICE_OPERAND],
  run: ({ context, flags, operands, stderr, stdout }) =>
    reportFailures(stderr, async () => {
      const selection = resolveStoreSelection(flags, context.readUserConfig);
      if (selection.backend !== '1password') {
        throw new UsageError(
          '`revoke` requires the 1password backend. Select it with --backend 1password or in the config.',
        );
      }
      if (flags.confirm?.trim() === '') throw new UsageError('--confirm requires a token ID.');
      const query = buildQuery(operands.service, flags.account, selection);
      const withQuery = flags.with === undefined ? undefined : parseSecretAddress(flags.with, selection);
      const outcome = await revokeSecret({
        api: createVercelTokenApi({ baseUrl: context.vercelApiUrl, fetch: context.fetch }),
        confirm: flags.confirm?.trim(),
        query,
        selection,
        store: context.openOnePasswordStore(selection.vault),
        withQuery,
      });

      if (outcome.kind === 'stopped') {
        stderr.write(`${PROGRAM_NAME}: revoke: ${outcome.message}\n`);
        return outcome.exitCode;
      }

      stdout.write(flags.json ? renderRevokeJson(outcome.report) : renderRevokeText(outcome.report));
      return outcome.exitCode;
    }),
});
