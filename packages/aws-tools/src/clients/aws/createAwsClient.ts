import { spawnSync, type SpawnSyncReturns } from 'node:child_process';

import { isRecord } from '@williamthorsen/toolbelt.objects';

// The codes and messages with which `aws` reports a login that has expired or is not configured.
const LOGIN_FAILURE_PATTERN =
  /ExpiredToken|Token has expired|Unable to locate credentials|Error loading SSO Token|SSO session associated with this profile has expired/;

/**
 * Creates a client that runs the first `aws` on the `PATH` of `env` under one profile and region. Every method
 * reports a failure as an outcome: Nothing throws.
 */
export function createAwsClient({ env, profile, region }: AwsClientOptions): AwsClient {
  function runAws(args: readonly string[]): SpawnSyncReturns<string> {
    return spawnSync('aws', [...args, '--profile', profile, '--region', region, '--output', 'json'], {
      encoding: 'utf8',
      env,
    });
  }

  function runJson(args: readonly string[]): AwsFailure | { kind: 'ok'; data: unknown } {
    const result = runAws(args);
    const failure = toFailure(result);
    if (failure !== undefined) return failure;

    return { kind: 'ok', data: parseJson(result.stdout) };
  }

  return {
    createAccessKey(user) {
      const outcome = runJson(['iam', 'create-access-key', '--user-name', user]);
      if (outcome.kind !== 'ok') return outcome;

      const accessKey = isRecord(outcome.data) ? outcome.data['AccessKey'] : undefined;
      if (!isRecord(accessKey)) return malformed('create-access-key');
      const { AccessKeyId: accessKeyId, SecretAccessKey: secretAccessKey } = accessKey;
      if (typeof accessKeyId !== 'string' || typeof secretAccessKey !== 'string') {
        return malformed('create-access-key');
      }

      return { kind: 'ok', accessKey: { accessKeyId, secretAccessKey } };
    },

    createUser(user, tags) {
      const outcome = runJson(['iam', 'create-user', '--user-name', user, '--tags', JSON.stringify(toTagList(tags))]);
      return outcome.kind === 'ok' ? { kind: 'ok' } : outcome;
    },

    deleteAccessKey(user, accessKeyId) {
      const outcome = runJson(['iam', 'delete-access-key', '--user-name', user, '--access-key-id', accessKeyId]);
      return outcome.kind === 'ok' ? { kind: 'ok' } : outcome;
    },

    getAccessKeyLastUsed(accessKeyId) {
      const outcome = runJson(['iam', 'get-access-key-last-used', '--access-key-id', accessKeyId]);
      if (outcome.kind === 'failed' && outcome.code === 'NoSuchEntity') return { kind: 'absent' };
      if (outcome.kind !== 'ok') return outcome;

      const lastUsed = isRecord(outcome.data) ? outcome.data['AccessKeyLastUsed'] : undefined;
      if (!isRecord(lastUsed)) return malformed('get-access-key-last-used');
      const lastUsedAt = lastUsed['LastUsedDate'];
      if (lastUsedAt !== undefined && typeof lastUsedAt !== 'string') return malformed('get-access-key-last-used');

      return { kind: 'ok', lastUsedAt };
    },

    getAccountId() {
      const outcome = runJson(['sts', 'get-caller-identity']);
      if (outcome.kind !== 'ok') return outcome;

      const account = isRecord(outcome.data) ? outcome.data['Account'] : undefined;
      return typeof account === 'string' ? { kind: 'ok', accountId: account } : malformed('get-caller-identity');
    },

    getUser(user) {
      const outcome = runJson(['iam', 'get-user', '--user-name', user]);
      if (outcome.kind === 'failed' && outcome.code === 'NoSuchEntity') return { kind: 'absent' };
      if (outcome.kind !== 'ok') return outcome;

      const found = isRecord(outcome.data) ? outcome.data['User'] : undefined;
      if (!isRecord(found)) return malformed('get-user');

      return { kind: 'found', tags: readTags(found['Tags']) };
    },

    getUserPolicy(user, policyName) {
      const outcome = runJson(['iam', 'get-user-policy', '--user-name', user, '--policy-name', policyName]);
      if (outcome.kind === 'failed' && outcome.code === 'NoSuchEntity') return { kind: 'absent' };
      if (outcome.kind !== 'ok') return outcome;

      const document = isRecord(outcome.data) ? outcome.data['PolicyDocument'] : undefined;
      return document === undefined ? malformed('get-user-policy') : { kind: 'found', document };
    },

    listAccessKeys(user) {
      const outcome = runJson(['iam', 'list-access-keys', '--user-name', user]);
      if (outcome.kind !== 'ok') return outcome;

      const metadata = isRecord(outcome.data) ? outcome.data['AccessKeyMetadata'] : undefined;
      if (!Array.isArray(metadata)) return malformed('list-access-keys');
      const accessKeys: AccessKeyListing[] = [];
      for (const entry of metadata) {
        const id = isRecord(entry) ? entry['AccessKeyId'] : undefined;
        const createdAt = isRecord(entry) ? entry['CreateDate'] : undefined;
        if (typeof id !== 'string' || typeof createdAt !== 'string') return malformed('list-access-keys');
        accessKeys.push({ accessKeyId: id, createdAt });
      }

      return { kind: 'ok', accessKeys };
    },

    listAccessKeyIds(user) {
      const outcome = runJson(['iam', 'list-access-keys', '--user-name', user]);
      if (outcome.kind !== 'ok') return outcome;

      const metadata = isRecord(outcome.data) ? outcome.data['AccessKeyMetadata'] : undefined;
      if (!Array.isArray(metadata)) return malformed('list-access-keys');
      const accessKeyIds = metadata
        .map((entry: unknown) => (isRecord(entry) ? entry['AccessKeyId'] : undefined))
        .filter((id): id is string => typeof id === 'string');

      return { kind: 'ok', accessKeyIds };
    },

    putUserPolicy(user, policyName, document) {
      const outcome = runJson([
        'iam',
        'put-user-policy',
        '--user-name',
        user,
        '--policy-name',
        policyName,
        '--policy-document',
        JSON.stringify(document),
      ]);
      return outcome.kind === 'ok' ? { kind: 'ok' } : outcome;
    },

    sendProofEmail({ accessKey, from, to }) {
      const result = spawnSync(
        'aws',
        [
          'sesv2',
          'send-email',
          '--from-email-address',
          from,
          '--destination',
          JSON.stringify({ ToAddresses: [to] }),
          '--content',
          JSON.stringify({
            Simple: {
              Body: { Text: { Data: `thor-aws proof that this key can send from ${from}.` } },
              Subject: { Data: 'thor-aws key proof' },
            },
          }),
          '--output',
          'json',
        ],
        { encoding: 'utf8', env: buildKeyEnv(env, accessKey, region) },
      );
      return toFailure(result) ?? { kind: 'ok' };
    },

    tagUser(user, tags) {
      const outcome = runJson(['iam', 'tag-user', '--user-name', user, '--tags', JSON.stringify(toTagList(tags))]);
      return outcome.kind === 'ok' ? { kind: 'ok' } : outcome;
    },
  };
}

/** Builds the environment of a call made with an access key: the inherited one without any `AWS_*` variable. */
export function buildKeyEnv(env: NodeJS.ProcessEnv, accessKey: AccessKey, region: string): NodeJS.ProcessEnv {
  const kept = Object.entries(env).filter(([name]) => !name.startsWith('AWS_'));

  return {
    ...Object.fromEntries(kept),
    AWS_ACCESS_KEY_ID: accessKey.accessKeyId,
    AWS_REGION: region,
    AWS_SECRET_ACCESS_KEY: accessKey.secretAccessKey,
  };
}

/** An IAM access key: its ID and its secret. */
export interface AccessKey {
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
}

/** An access key as IAM lists it: its ID and its creation time, as ISO 8601. */
export interface AccessKeyListing {
  readonly accessKeyId: string;
  readonly createdAt: string;
}

/** The methods that `provision-sender` and the SES route call on AWS. */
export interface AwsClient {
  readonly createAccessKey: (user: string) => AwsFailure | { kind: 'ok'; accessKey: AccessKey };
  readonly createUser: (user: string, tags: Readonly<Record<string, string>>) => AwsOutcome;
  readonly deleteAccessKey: (user: string, accessKeyId: string) => AwsOutcome;
  /** Reads when a key was last used, as ISO 8601, or `undefined` for a key that has not been used. */
  readonly getAccessKeyLastUsed: (
    accessKeyId: string,
  ) => AwsFailure | { kind: 'absent' } | { kind: 'ok'; lastUsedAt: string | undefined };
  readonly getAccountId: () => AwsFailure | { kind: 'ok'; accountId: string };
  readonly getUser: (
    user: string,
  ) => AwsFailure | { kind: 'absent' } | { kind: 'found'; tags: Readonly<Record<string, string>> };
  readonly getUserPolicy: (
    user: string,
    policyName: string,
  ) => AwsFailure | { kind: 'absent' } | { kind: 'found'; document: unknown };
  readonly listAccessKeyIds: (user: string) => AwsFailure | { kind: 'ok'; accessKeyIds: string[] };
  readonly listAccessKeys: (user: string) => AwsFailure | { kind: 'ok'; accessKeys: AccessKeyListing[] };
  readonly putUserPolicy: (user: string, policyName: string, document: unknown) => AwsOutcome;
  /** Sends a message with the given key rather than the profile, so that the send shows what the key may do. */
  readonly sendProofEmail: (input: { accessKey: AccessKey; from: string; to: string }) => AwsOutcome;
  readonly tagUser: (user: string, tags: Readonly<Record<string, string>>) => AwsOutcome;
}

/** The options of `createAwsClient`. */
export interface AwsClientOptions {
  readonly env: NodeJS.ProcessEnv;
  readonly profile: string;
  readonly region: string;
}

/** A failed call: `aws` missing from the `PATH`, or a call that failed, with the error code that `aws` reported. */
export type AwsFailure =
  | {
      readonly kind: 'failed';
      readonly code: string | undefined;
      readonly detail: string;
      /** Whether the failure names a login that has expired or is not configured. */
      readonly isLoginFailure: boolean;
    }
  | { readonly kind: 'missing' };

/** The outcome of a call that does not return data. */
export type AwsOutcome = AwsFailure | { kind: 'ok' };

// region | Helpers

/** Returns the message of a failed call, taken from the last line that `aws` wrote to stderr. */
function describeFailure(result: SpawnSyncReturns<string>): string {
  const lines = result.stderr
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');

  return lines.at(-1) ?? `aws exited with ${result.status ?? result.signal ?? 'an unknown status'}`;
}

/** Returns the failure of a call whose output does not have the expected shape. */
function malformed(operation: string): AwsFailure {
  return {
    kind: 'failed',
    code: undefined,
    detail: `aws ${operation} returned output of an unexpected shape`,
    isLoginFailure: false,
  };
}

/** Parses `aws`'s JSON output, returning `undefined` for empty or unparsable output. */
function parseJson(text: string): unknown {
  if (text.trim() === '') return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Returns the tags of an IAM user as a map, ignoring entries of an unexpected shape. */
function readTags(value: unknown): Record<string, string> {
  if (!Array.isArray(value)) return {};

  const entries = value
    .map((tag: unknown) => (isRecord(tag) ? [tag['Key'], tag['Value']] : []))
    .filter((pair): pair is [string, string] => typeof pair[0] === 'string' && typeof pair[1] === 'string');
  return Object.fromEntries(entries);
}

/** Converts a spawn result into a failure, or returns `undefined` when the call succeeded. */
function toFailure(result: SpawnSyncReturns<string>): AwsFailure | undefined {
  if (result.error !== undefined) {
    if ('code' in result.error && result.error.code === 'ENOENT') return { kind: 'missing' };
    return { kind: 'failed', code: undefined, detail: result.error.message, isLoginFailure: false };
  }
  if (result.status === 0) return undefined;

  const code = /An error occurred \(([^)]+)\)/.exec(result.stderr)?.[1];
  return {
    kind: 'failed',
    code,
    detail: describeFailure(result),
    isLoginFailure: LOGIN_FAILURE_PATTERN.test(result.stderr),
  };
}

/** Converts a tag map into the list shape that IAM takes. */
function toTagList(tags: Readonly<Record<string, string>>): { Key: string; Value: string }[] {
  return Object.entries(tags).map(([Key, Value]) => ({ Key, Value }));
}

// endregion | Helpers
