import { type Command, createCli, UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import { createIssuerRoutes } from '../issuers/createIssuerRoutes.ts';
import { buildQuery, SECRET_FLAGS, SERVICE_OPERAND } from './buildQuery.ts';
import { issueSecret } from './issueSecret.ts';
import { renderIssueJson, renderIssueText } from './renderIssueResult.ts';
import { PROGRAM_NAME, reportFailures } from './reportFailures.ts';
import { resolveStoreSelection } from './resolveStoreSelection.ts';
import type { RunEffects } from './run.ts';

const { defineCommand } = createCli<RunEffects>();

/** The `issue` command, which creates a secret's first value through its issuer's API and stores it. */
export const issueCommand: Command<RunEffects> = defineCommand({
  summary: "Create a secret's first value through its issuer's API and store it",
  description: `Create the first value of a secret that is not stored, through the API of the issuer that --issuer names,
and store it in a new item with the issuer, each --setting in the item's Settings section, and the value's username.
Every value that the issuer already holds for the same user is recorded as pending revocation, for
\`${PROGRAM_NAME} revoke --confirm <id>\` to revoke once nothing uses it. A route that proves its value does so after
the store. \`issue\` pushes nothing: add the consumers with \`${PROGRAM_NAME} consumer add\`, then run
\`${PROGRAM_NAME} rotate\`, which resumes with the stored value, pushes it, and redeploys. Requires the 1password
backend.`,
  epilog: `Issuers:
  AWS SES The value is an access key of an IAM user that already exists; \`thor-aws ses provision-sender\` creates
          one. The settings name the \`aws\` profile and region with which every step runs, the IAM user, the From
          address, and optionally the SES identity (default: the From address's domain): --setting profile=,
          user=, region=, from=, and identity=. The item stores the key's secret as its value and its ID as its
          username. The issue is refused while the user holds two keys, the most that IAM allows. The proof sends
          from the From address to SES's mailbox simulator, retried while the key propagates, and requires a send
          from another address on the identity to be refused.

An issuer whose route cannot issue a first value, such as Vercel, stops before any change; store its value with
\`${PROGRAM_NAME} set\` or \`${PROGRAM_NAME} capture\`. A secret that is already stored stops too; replace its value
with \`${PROGRAM_NAME} rotate\`.

The value is created only once every read and check has passed. A value that cannot be stored is deleted. A failed
proof deletes the new item, then the value; a value whose item cannot be deleted is kept and named. The value never
reaches an argument or any output.

--dry-run runs every read and check and creates and stores nothing. --json prints the secret, the issuer, the new
value's ID and expiry, whether it was stored, its proof (\`proved\`, \`failed\`, or \`null\` without one), the IDs
pending revocation, and the step at which a failure stopped the issue.

Exit codes:
  0  The value is stored and proved, or would be under --dry-run
  1  The secret is already stored, its issuer cannot issue a first value, the issuer refused, or the proof failed
  2  Usage or validation error
  3  1Password or the issuer could not be reached, or a failed proof's deletion of the item failed`,
  examples: [
    {
      command:
        '{invocation} ses-key --issuer "AWS SES" --setting profile=admin --setting user=app-ses --setting region=ca-central-1 --setting from=sign-in@example.com',
      description: "Issue an SES sender's first key",
    },
    {
      command:
        '{invocation} ses-key --issuer "AWS SES" --setting profile=admin --setting user=app-ses --setting region=ca-central-1 --setting from=sign-in@example.com --dry-run',
      description: 'Run the checks and change nothing',
    },
  ],
  flags: {
    ...SECRET_FLAGS,
    dryRun: { type: 'boolean', description: 'Run the checks and change nothing', short: 'n' },
    issuer: { type: 'string', description: 'The issuer that creates the value', valueHint: 'name' },
    json: { type: 'boolean', description: 'Print the result as JSON on stdout' },
    setting: {
      type: 'string',
      description: "Record a setting in the item's Settings section",
      multiple: true,
      valueHint: 'name=value',
    },
  },
  operands: [SERVICE_OPERAND],
  run: ({ context, flags, operands, stderr, stdout }) =>
    reportFailures(stderr, async () => {
      if (flags.issuer === undefined || flags.issuer === '') throw new UsageError('`issue` requires --issuer <name>.');
      const settings = parseSettings(flags.setting);
      const selection = resolveStoreSelection(flags, context.readUserConfig);
      if (selection.backend !== '1password') {
        throw new UsageError(
          '`issue` requires the 1password backend. Select it with --backend 1password or in the config.',
        );
      }
      const query = buildQuery(operands.service, flags.account, selection);
      const outcome = await issueSecret({
        dryRun: flags.dryRun,
        effects: context,
        issuer: flags.issuer,
        query,
        routes: createIssuerRoutes({ env: context.env, fetch: context.fetch, vercelApiUrl: context.vercelApiUrl }),
        settings,
        store: context.openOnePasswordStore(selection.vault),
      });

      if (outcome.kind === 'stopped') {
        stderr.write(`${PROGRAM_NAME}: issue: ${outcome.message}\n`);
        return outcome.exitCode;
      }

      stdout.write(flags.json ? renderIssueJson(outcome.report) : renderIssueText(outcome.report));
      return outcome.exitCode;
    }),
});

// region | Helpers

/** Parses each `--setting <name>=<value>`, refusing an empty name or value and a name given twice. */
function parseSettings(values: readonly string[]): Record<string, string> {
  const settings: Record<string, string> = {};
  for (const entry of values) {
    const equals = entry.indexOf('=');
    const name = equals === -1 ? '' : entry.slice(0, equals);
    const value = equals === -1 ? '' : entry.slice(equals + 1);
    if (name === '' || value === '') {
      throw new UsageError(`--setting takes <name>=<value> with a non-empty name and value: '${entry}'`);
    }
    if (Object.hasOwn(settings, name)) throw new UsageError(`--setting names ${name} twice.`);
    settings[name] = value;
  }

  return settings;
}

// endregion | Helpers
