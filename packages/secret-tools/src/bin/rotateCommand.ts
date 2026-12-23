import { type Command, createCli, UsageError } from '@williamthorsen/toolbelt.cli/candidate';
import { describeError } from '@williamthorsen/toolbelt.errors';
import { type SecretQuery, SecretStoreError } from '@williamthorsen/toolbelt.secrets/candidate';

import { type ConsumerPushOutcome, pushToConsumer } from '../consumers/pushToConsumer.ts';
import { type DeploymentOutcome, takeEffect } from '../consumers/takeEffect.ts';
import { findIssuerRoute } from '../issuers/findIssuerRoute.ts';
import {
  createSuccessorToken,
  createVercelTokenApi,
  planSuccessorToken,
  type SuccessorFailure,
  type SuccessorInput,
  type VercelTokenApi,
} from '../issuers/vercelTokens.ts';
import { buildItemTitle } from '../onepassword/buildItemTitle.ts';
import type { OnePasswordStore, StoredSecret } from '../onepassword/createOnePasswordStore.ts';
import { buildQuery, SECRET_FLAGS, SERVICE_OPERAND } from './buildQuery.ts';
import { renderRotateJson, renderRotateText, type RotateReport } from './renderRotateResult.ts';
import { EXIT_BACKEND, EXIT_NO_RESULT, EXIT_OK, PROGRAM_NAME, reportFailures } from './reportFailures.ts';
import { resolveStoreSelection, type StoreSelection } from './resolveStoreSelection.ts';
import type { RunEffects } from './run.ts';

const { defineCommand } = createCli<RunEffects>();

/** The `rotate` command, which replaces a secret with a successor that its issuer's API creates. */
export const rotateCommand: Command<RunEffects> = defineCommand({
  summary: "Replace a secret with a successor that its issuer's API creates",
  description: `Create the successor of a stored token through its issuer's API, store it with its expiry, push it to
every consumer, and redeploy each Vercel project that consumes it, so that the new value takes effect. The old
token is left valid and reported as ready to revoke, and its ID is recorded on the item as pending revocation.
Requires the 1password backend.`,
  epilog: `Issuers:
  Vercel  The secret's issuer metadata names Vercel. The successor takes the old token's name, scope (the
          account, a team, or one project), and lifetime, counted from now; a scope that it cannot copy is
          refused rather than widened. A token with the Full Account scope authenticates the creation: the
          secret itself, the secret that --with names, or the one recorded by an earlier --with.

An issuer without a route stops before any change and names the page at which to create the successor in a
browser, to store with \`${PROGRAM_NAME} capture\`. Record a secret's issuer with \`${PROGRAM_NAME} set --issuer\`.

The new token is created only once every read and check has passed. A token that cannot be stored is deleted, so
that a failed rotation leaves the old value in force. Each Vercel project is redeployed once, after its variables
are pushed, and is reported as serving once its production domains serve the new deployment. Neither token's value
reaches an argument or any output.

--dry-run runs every read and check, including each Vercel consumer's \`vercel env ls\` check, and creates,
stores, pushes, and redeploys nothing. --json prints the secret, the issuer, the creating secret, the new token's
ID and expiry, whether it was stored, each consumer's outcome, each project's redeploy, the token pending
revocation, and the step at which a failure stopped the rotation.

Exit codes:
  0  The successor is stored, pushed, and serving, or would be under --dry-run
  1  The secret is not stored, its issuer has no route, the creating token cannot create the successor, or a
     consumer, a redeploy, or a production check failed
  2  Usage or validation error
  3  1Password or Vercel could not be reached, or Vercel did not accept the creating token`,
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
      const outcome = await rotate({
        api: createVercelTokenApi({ baseUrl: context.vercelApiUrl, fetch: context.fetch }),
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

// region | Helpers

/**
 * Runs a dry run's reads and checks, the successor route's and each consumer's, and returns its report. Nothing is
 * created, stored, pushed, or redeployed.
 */
async function checkRotation(
  report: RotateDraft,
  input: SuccessorInput,
  stored: StoredSecret,
  effects: RunEffects,
): Promise<RotateOutcome> {
  const plan = await planSuccessorToken(input);
  if (!plan.ok) return failAt(report, plan.step, plan.reason, exitCodeFor(plan));

  report.pendingRevocation = plan.oldToken.id;
  report.consumers = stored.addresses.map((address) =>
    pushToConsumer(address, stored.value, { dryRun: true, now: effects.now, runCli: effects.runConsumerCli }),
  );
  return finish(report);
}

/** Describes why a secret's issuer does not let `rotate` create its successor, or returns `undefined` when it does. */
function describeMissingRoute(
  query: SecretQuery,
  issuer: string | undefined,
  renewalUrl: string | undefined,
): string | undefined {
  const secret = buildItemTitle(query);
  if (issuer === undefined) {
    return `"${secret}" does not record its issuer; record it with ${PROGRAM_NAME} set ${query.service} --issuer <name>`;
  }
  if (findIssuerRoute(issuer) !== undefined) return undefined;

  const page = renewalUrl ?? "the issuer's token page";
  return `${issuer} does not have a creation route; create the successor at ${page} and store it with ${PROGRAM_NAME} capture ${query.service}`;
}

/** Returns the exit code for a failure of the successor route: 3 when Vercel cannot serve the request, else 1. */
function exitCodeFor(failure: SuccessorFailure): number {
  return failure.kind === 'unauthorized' || failure.kind === 'unavailable' || failure.kind === 'unreachable'
    ? EXIT_BACKEND
    : EXIT_NO_RESULT;
}

/** Records the step at which the rotation stopped and returns the report with the exit code. */
function failAt(report: RotateDraft, step: string, reason: string, exitCode: number): RotateOutcome {
  report.failure = { reason, step };

  return { exitCode, kind: 'reported', notes: [], report };
}

/**
 * Returns the report of a rotation that ran to its end, exiting 1 when a consumer, a redeploy, or a production
 * check failed, and noting a secret without consumers.
 */
function finish(report: RotateDraft, notes: readonly string[] = [], exitCode?: number): RotateOutcome {
  const consumerNote =
    report.consumers.length === 0
      ? [`"${report.secret}" has no consumers; add one with ${PROGRAM_NAME} consumer add`]
      : [];
  const failed =
    report.consumers.some(({ status }) => status === 'failed') ||
    report.deployments.some(({ status }) => status !== 'serving');

  return {
    exitCode: exitCode ?? (failed ? EXIT_NO_RESULT : EXIT_OK),
    kind: 'reported',
    notes: [...consumerNote, ...notes],
    report,
  };
}

/** Formats a time in milliseconds since the epoch as its UTC date, `YYYY-MM-DD`. */
function formatDate(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

/** Parses `<service>[:<account>]` into the query that names a stored secret. */
function parseSecretAddress(address: string, selection: StoreSelection): SecretQuery {
  const colon = address.indexOf(':');

  return colon === -1
    ? buildQuery(address, undefined, selection)
    : buildQuery(address.slice(0, colon), address.slice(colon + 1), selection);
}

/**
 * Runs a rotation's steps in order and returns its report. A step that fails stops the steps after it, except that
 * a failed consumer does not stop the others or the redeploys of the projects that were pushed.
 */
async function rotate({
  api,
  dryRun,
  effects,
  query,
  selection,
  store,
  withQuery,
}: RotateInput): Promise<RotateOutcome> {
  const secret = buildItemTitle(query);
  const stored = store.readSecret(query);
  if (stored === 'missing') return stop(EXIT_NO_RESULT, `The secret "${secret}" is not stored.`);

  const { issuer, renewalUrl, rotatedWith } = stored.metadata;
  const missingRoute = describeMissingRoute(query, issuer, renewalUrl);
  if (missingRoute !== undefined || issuer === undefined) return stop(EXIT_NO_RESULT, missingRoute ?? '');

  const creatingQuery = withQuery ?? (rotatedWith === undefined ? query : parseSecretAddress(rotatedWith, selection));
  const creatingSecret = buildItemTitle(creatingQuery);
  const creating = creatingSecret === secret ? stored : store.readSecret(creatingQuery);
  if (creating === 'missing') {
    return stop(EXIT_NO_RESULT, `The creating secret "${creatingSecret}" is not stored.`);
  }

  const report: RotateDraft = {
    consumers: [],
    creatingSecret,
    deployments: [],
    dryRun,
    failure: null,
    issuer,
    newToken: null,
    pendingRevocation: null,
    secret,
    stored: false,
  };
  const input = { api, creatingToken: creating.value, now: effects.now, oldValue: stored.value };

  if (dryRun) return checkRotation(report, input, stored, effects);

  const created = await createSuccessorToken(input);
  if (!created.ok) return failAt(report, created.step, created.reason, exitCodeFor(created));
  const expiresOn = created.token.expiresAt === undefined ? null : formatDate(created.token.expiresAt);
  report.newToken = { expiresOn, id: created.token.id };

  try {
    store.setSecret(query, created.value, {
      ...(expiresOn !== null && { expiresOn }),
      pendingRevocation: created.oldTokenId,
      ...(withQuery !== undefined && { rotatedWith: creatingSecret }),
    });
  } catch (error) {
    if (!(error instanceof SecretStoreError)) throw error;

    const deleted = await api.deleteToken(creating.value, created.token.id);
    const cleanup = deleted.ok
      ? `deleted the new token ${created.token.id}`
      : `the new token ${created.token.id} could not be deleted (${deleted.failure.detail}); delete it in Vercel`;
    return failAt(report, 'store', `${describeError(error)}; ${cleanup}`, EXIT_BACKEND);
  }
  report.stored = true;
  report.pendingRevocation = created.oldTokenId;

  const pushed = store.pushToConsumers(query, (value, addresses) =>
    addresses.map((address) =>
      pushToConsumer(address, value, { dryRun: false, now: effects.now, runCli: effects.runConsumerCli }),
    ),
  );
  if (pushed === 'missing')
    return failAt(report, 'push', `The secret "${secret}" is no longer stored.`, EXIT_NO_RESULT);
  report.consumers = pushed.outcomes;

  const pushedAddresses = pushed.outcomes.filter(({ status }) => status === 'pushed').map(({ address }) => address);
  report.deployments = await takeEffect(pushedAddresses, { runCli: effects.runConsumerCli, sleep: effects.sleep });

  const notes = pushed.recordFailure === undefined ? [] : [`the pushes were not recorded: ${pushed.recordFailure}`];
  return finish(report, notes, pushed.recordFailure === undefined ? undefined : EXIT_BACKEND);
}

/** A report under construction, whose fields each step fills in. */
interface RotateDraft {
  consumers: readonly ConsumerPushOutcome[];
  creatingSecret: string;
  deployments: readonly DeploymentOutcome[];
  dryRun: boolean;
  failure: { readonly reason: string; readonly step: string } | null;
  issuer: string;
  newToken: { readonly expiresOn: string | null; readonly id: string } | null;
  pendingRevocation: string | null;
  secret: string;
  stored: boolean;
}

/** What `rotate` takes. */
interface RotateInput {
  readonly api: VercelTokenApi;
  readonly dryRun: boolean;
  readonly effects: RunEffects;
  readonly query: SecretQuery;
  readonly selection: StoreSelection;
  readonly store: OnePasswordStore;
  readonly withQuery: SecretQuery | undefined;
}

/** How a rotation ended: with a report, or stopped before it had anything to report. */
type RotateOutcome =
  | {
      readonly exitCode: number;
      readonly kind: 'reported';
      readonly notes: readonly string[];
      readonly report: RotateReport;
    }
  | { readonly exitCode: number; readonly kind: 'stopped'; readonly message: string };

/** Returns the outcome of a rotation that stopped before any report. */
function stop(exitCode: number, message: string): RotateOutcome {
  return { exitCode, kind: 'stopped', message };
}

// endregion | Helpers
