import { type Command, createCli, UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import { createIssuerRoutes } from '../issuers/createIssuerRoutes.ts';
import { buildQuery, SECRET_FLAGS, SERVICE_OPERAND } from './buildQuery.ts';
import { DEFAULT_TIMEOUT_SECONDS, parseEndpoint, parseTimeout, requireOption } from './parseBrowserFlags.ts';
import { renderRevokeJson, renderRevokeText } from './renderRevokeResult.ts';
import { PROGRAM_NAME, reportFailures } from './reportFailures.ts';
import { parseSecretAddress } from './resolveCreatingSecret.ts';
import { resolveStoreSelection } from './resolveStoreSelection.ts';
import { type BrowserRevocation, revokeSecret } from './revokeSecret.ts';
import type { RunEffects } from './run.ts';

/** The flags that `revoke` reads to revoke a token in the browser. */
interface BrowserFlagValues {
  readonly alreadyRevoked: boolean | undefined;
  readonly confirm: string | undefined;
  readonly confirmSelector: string | undefined;
  readonly dialogSelector: string | undefined;
  readonly endpoint: string | undefined;
  readonly page: string | undefined;
  readonly revokeSelector: string | undefined;
  readonly timeout: string | undefined;
  readonly with: string | undefined;
}

const { defineCommand } = createCli<RunEffects>();

/** The `revoke` command, which revokes a token that a rotation replaced, once the developer confirms it. */
export const revokeCommand: Command<RunEffects> = defineCommand({
  summary: 'Revoke a token that a rotation replaced, once it is confirmed',
  description: `List the tokens that a secret's item records as pending revocation, and change nothing. With --confirm,
revoke that one token at its issuer, through its API or in a browser, and remove it from the item. An agent passes
--confirm only after the developer confirms the revocation. Requires the 1password backend.`,
  epilog: `Issuers:
  Vercel  The token is deleted through Vercel's API, authenticated as \`${PROGRAM_NAME} rotate\` is: by the secret
          that --with names, the one recorded by an earlier --with, or the secret itself. The listing shows
          each token's name, creation date, expiry, and last use.
  AWS SES The access key is deleted through \`aws\`, under the profile and region of the item's Settings
          section. The listing shows each key's creation date and last use. A key that IAM no longer lists is
          removed from the item without a request, and the key whose ID the item stores is refused.
  Other   An issuer without an API, such as Atlassian, records each token by the label that \`${PROGRAM_NAME} capture
          --label\` recorded, and the listing makes no request. The token is revoked in a page that is already
          open in a browser that runs with remote debugging, as \`${PROGRAM_NAME} capture\` uses one.

The browser route takes --endpoint, the page's selectors, and --confirm <label>. --page selects the page whose URL
starts with the prefix; without it, the browser must have exactly one page. --revoke-selector must match exactly
one element, the control that opens the token's revocation dialog. \`revoke\` clicks it, waits for an element
that --dialog-selector matches whose text contains the label, and clicks the one element inside that dialog that
--confirm-selector matches. A dialog that does not name the label is left open without confirming. \`revoke\` then
waits for the dialog to close, reloads the page, and removes the label from the item only when --revoke-selector no
longer matches anything. --timeout is how long each wait may take (default: ${DEFAULT_TIMEOUT_SECONDS} seconds).
The page's text never reaches any output.

--already-revoked removes the confirmed label from the item without opening a page, for a token that the issuer no
longer lists, such as one that a run revoked before it could update the item. An agent passes it only after the
developer confirms that the token is gone from the issuer's page. It takes --confirm <label>, and only an issuer
without an API takes it.

--confirm takes a token ID that \`${PROGRAM_NAME} rotate\` reported and recorded, or a label that \`capture --label\`
recorded, never a token's value, and revokes only an entry that the item records as pending revocation. It refuses
while a consumer of the secret is behind its current value, since that consumer may still use the old token, and
refuses a Vercel token that matches the current value. A Vercel token that Vercel no longer lists is removed from
the item without a request to revoke it. A token's value never reaches an argument or any output.

--json prints the secret, the issuer, the route (\`api\` or \`browser\`), the creating secret (\`null\` in the
browser), the confirmed entry, each pending token (its ID, status, name, and dates), each consumer that is behind,
whether the item was updated, and the step at which a failure stopped the revocation.

Exit codes:
  0  The pending tokens are listed, or the confirmed token is revoked, or confirmed as already revoked, and
     removed from the item
  1  The secret is not stored, nothing is pending, the entry is not pending, a consumer is behind, the creating
     secret is not stored, or the issuer refused the request; in the browser, the browser options are missing, the
     revoke selector does not match one element, the dialog did not appear, did not name the label, or did not
     close, or the revoke control was still listed after the reload
  2  Usage or validation error, including the browser options or --already-revoked for an issuer with an API, and
     a browser that has no page, or several, that --page selects
  3  1Password, the issuer, or the browser could not be reached, the issuer did not accept the creating token, or
     the revoked token could not be removed from the item`,
  examples: [
    { command: '{invocation} vercel-deploy-token', description: 'List the tokens pending revocation' },
    {
      command: '{invocation} vercel-deploy-token --confirm tok_8Qa1',
      description: 'Revoke one of them, once the developer confirms',
    },
    {
      command:
        "{invocation} atlassian-api-token --confirm 'atlassian-api-token 2026-06-24' \\\n" +
        '  --endpoint http://127.0.0.1:19400 --page https://id.atlassian.com/ \\\n' +
        '  --revoke-selector \'[data-testid="deleteApiToken-atlassian-api-token 2026-06-24"]\' \\\n' +
        '  --dialog-selector \'[role="dialog"]\' --confirm-selector \'[data-testid="confirmation-modal-confirm-button"]\'',
      description: 'Revoke an Atlassian token in the browser, once the developer confirms',
    },
  ],
  flags: {
    ...SECRET_FLAGS,
    alreadyRevoked: {
      type: 'boolean',
      description: 'Remove the confirmed label without opening a page, since the issuer no longer lists its token',
    },
    confirm: {
      type: 'string',
      description: 'Revoke the pending token with this ID or label',
      valueHint: 'id|label',
    },
    confirmSelector: {
      type: 'string',
      description: 'CSS selector, inside the dialog, of the element that confirms the revocation',
      valueHint: 'selector',
    },
    dialogSelector: {
      type: 'string',
      description: 'CSS selector of the dialog that names the token',
      valueHint: 'selector',
    },
    endpoint: {
      type: 'string',
      description: 'Revoke in the browser whose DevTools HTTP endpoint this is',
      valueHint: 'url',
    },
    json: { type: 'boolean', description: 'Print the result as JSON on stdout' },
    page: {
      type: 'string',
      description: 'Act on the page whose URL starts with this prefix (default: the only page)',
      valueHint: 'url-prefix',
    },
    revokeSelector: {
      type: 'string',
      description: "CSS selector of the control that opens the token's revocation dialog",
      valueHint: 'selector',
    },
    timeout: {
      type: 'string',
      description: `Seconds that each wait in the browser may take (default: ${DEFAULT_TIMEOUT_SECONDS})`,
      valueHint: 'seconds',
    },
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
      if (flags.confirm?.trim() === '') throw new UsageError('--confirm requires a token ID or label.');
      const browser = parseBrowserRevocation(flags, context);
      const query = buildQuery(operands.service, flags.account, selection);
      const withQuery = flags.with === undefined ? undefined : parseSecretAddress(flags.with, selection);
      const outcome = await revokeSecret({
        effects: context,
        routes: createIssuerRoutes({ env: context.env, fetch: context.fetch, vercelApiUrl: context.vercelApiUrl }),
        ...(browser !== undefined && { browser }),
        ...(flags.alreadyRevoked && { alreadyRevoked: true }),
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

// region | Helpers

/**
 * Returns the browser route that the flags select, or `undefined` without `--endpoint`. A browser option without
 * `--endpoint`, `--endpoint` without `--confirm` or with `--with` or `--already-revoked`, `--already-revoked` without
 * `--confirm`, and a missing selector are usage errors.
 */
function parseBrowserRevocation(flags: BrowserFlagValues, context: RunEffects): BrowserRevocation | undefined {
  const { confirmSelector, dialogSelector, endpoint, page, revokeSelector, timeout } = flags;
  if (flags.alreadyRevoked === true) {
    if (flags.confirm === undefined) throw new UsageError('--already-revoked requires --confirm <label>.');
    if (endpoint !== undefined) {
      throw new UsageError('--already-revoked removes a label without a page and cannot be used with --endpoint.');
    }
  }
  if (endpoint === undefined) {
    const given = [
      ['--confirm-selector', confirmSelector],
      ['--dialog-selector', dialogSelector],
      ['--page', page],
      ['--revoke-selector', revokeSelector],
      ['--timeout', timeout],
    ].find(([, value]) => value !== undefined);
    if (given !== undefined) throw new UsageError(`${given[0]} revokes in the browser and requires --endpoint.`);

    return undefined;
  }
  if (flags.confirm === undefined) {
    throw new UsageError('--endpoint revokes one token in the browser and requires --confirm <label>.');
  }
  if (flags.with !== undefined) throw new UsageError('--with authenticates an API and cannot be used with --endpoint.');

  const url = parseEndpoint(endpoint);
  // Check the selectors in the order in which the route uses them.
  const revoke = requireOption('--revoke-selector', revokeSelector);
  const dialog = requireOption('--dialog-selector', dialogSelector);
  const confirm = requireOption('--confirm-selector', confirmSelector);

  return {
    confirmSelector: confirm,
    dialogSelector: dialog,
    openPage: () =>
      context.openDevToolsPage(page === undefined ? { endpoint: url } : { endpoint: url, urlPrefix: page }),
    revokeSelector: revoke,
    timeoutMilliseconds: parseTimeout(timeout) * 1000,
  };
}

// endregion | Helpers
