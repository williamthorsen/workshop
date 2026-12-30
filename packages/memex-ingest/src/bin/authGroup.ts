import { createCli, type Group } from '@williamthorsen/toolbelt.cli/candidate';

import { GMAIL_CREDENTIAL_SERVICE } from '../gmail/gmailCredential.ts';
import { authorizeGmail } from './authGmail.ts';
import { EXIT_FAILED, EXIT_OK } from './exitCodes.ts';
import type { RunEffects } from './run.ts';

const { defineCommand, defineGroup } = createCli<RunEffects>();

const AUTH_GMAIL_DESCRIPTION = `Grant memex-ingest read-only access to a Gmail mailbox and store the credential with
which a run reads it.

The command runs Google's OAuth flow for installed apps: It listens on a loopback port, prints the URL of Google's
consent page and opens it in the browser, and waits up to 5 minutes for the redirect. It asks for the gmail.readonly
scope alone. Once Google grants access, it checks that the granted mailbox is <account> and stores the OAuth client
and the refresh token in the macOS keychain, under the service ${GMAIL_CREDENTIAL_SERVICE} with the lowercase address
as the account, replacing any credential stored there. A consent to another account stores nothing.

--client names the OAuth client's JSON, which Google Cloud console downloads for a client of type Desktop app.
Without it, the command reuses the client of the credential already stored for <account>. The package README's
"Reading Gmail" section states how to create the client. macOS only.`;

const AUTH_GMAIL_EPILOG = `Examples:
  memex-ingest auth gmail me@example.com --client ~/Downloads/client_secret.json
  memex-ingest auth gmail me@example.com`;

/** The `auth` command group, which stores the credentials with which a run reads a source. */
export const authGroup: Group<RunEffects> = defineGroup({
  summary: 'Store the credentials of a source',
  commands: {
    gmail: defineCommand({
      summary: 'Grant read-only access to a Gmail mailbox and store its credential',
      description: AUTH_GMAIL_DESCRIPTION,
      epilog: AUTH_GMAIL_EPILOG,
      flags: {
        client: { type: 'string', description: "The OAuth client's JSON file", valueHint: 'path' },
      },
      operands: [{ name: 'account', description: "The mailbox's address" }],
      run: async ({ context, flags, operands, stderr, stdout }) => {
        const result = await authorizeGmail({
          account: operands.account,
          clientPath: flags.client,
          effects: context,
          stderr,
        });
        if (result.kind === 'failed') {
          stderr.write(`memex-ingest auth gmail: ${result.message}\n`);
          return EXIT_FAILED;
        }
        stdout.write(`Stored the Gmail credential for ${result.account}.\n`);
        return EXIT_OK;
      },
    }),
  },
});
