import { describe, expect, it } from 'vitest';

import type { AccessKeyListing, AwsClient, AwsFailure, AwsOutcome } from '../../clients/aws/createAwsClient.ts';
import { createSesRoute } from '../createSesRoute.ts';
import type { IssueContext, RouteContext, StoredMetadata } from '../issuerShapes.ts';

const SETTINGS = { from: 'sign-in@example.com', profile: 'admin', region: 'ca-central-1', user: 'app-ses' };

const STORED_KEY = 'AKIASTORED';

const DENIED: AwsFailure = { kind: 'failed', code: 'AccessDenied', detail: 'denied', isLoginFailure: false };

describe(createSesRoute, () => {
  describe('plan', () => {
    it('returns the stored key as the entry pending revocation, reading IAM only', async () => {
      const world = createWorld({ keys: [STORED_KEY] });

      const plan = await world.route.plan(createContext());

      expect(plan).toStrictEqual({ data: { pendingEntry: STORED_KEY }, ok: true });
      expect(world.events).toStrictEqual(['client admin ca-central-1', 'listAccessKeys app-ses']);
    });

    it('names each missing required setting', async () => {
      const world = createWorld({ keys: [STORED_KEY] });

      const plan = await world.route.plan(createContext({ settings: { profile: 'admin', region: 'ca-central-1' } }));

      expect(plan).toStrictEqual({
        failure: {
          kind: 'failed',
          reason: '"ses-key" lacks the settings user, from in its Settings section',
          step: 'read-settings',
        },
        ok: false,
      });
      expect(world.events).toStrictEqual([]);
    });

    it('refuses an item that does not record its key ID', async () => {
      const plan = await createWorld({ keys: [] }).route.plan(createContext({ username: undefined }));

      expect(plan).toMatchObject({
        failure: { reason: `"ses-key" does not record its key's ID as its username`, step: 'read-settings' },
      });
    });

    it('refuses an identity setting that is an email address', async () => {
      const plan = await createWorld({ keys: [] }).route.plan(
        createContext({ settings: { ...SETTINGS, identity: 'me@example.com' } }),
      );

      expect(plan).toMatchObject({
        failure: {
          reason: "the identity setting takes a domain, not an email address: 'me@example.com'",
          step: 'read-settings',
        },
      });
    });

    it('refuses a key that the item neither stores nor records as pending', async () => {
      const plan = await createWorld({ keys: [STORED_KEY, 'AKIASTRAY'] }).route.plan(createContext());

      expect(plan).toMatchObject({
        failure: {
          kind: 'failed',
          reason: expect.stringContaining('user app-ses holds key AKIASTRAY, which "ses-key" neither stores nor'),
          step: 'check-keys',
        },
      });
    });

    it('refuses a user that already holds two keys, naming the revoke command of the pending one', async () => {
      const plan = await createWorld({ keys: [STORED_KEY, 'AKIAPENDING'] }).route.plan(
        createContext({ pendingRevocation: 'AKIAGONE, AKIAPENDING' }),
      );

      expect(plan).toMatchObject({
        failure: {
          reason:
            'user app-ses already holds two keys, the most that IAM allows; revoke the pending one first: ' +
            'thor-secret revoke ses-key --confirm AKIAPENDING',
          step: 'check-keys',
        },
      });
    });

    it('reports an expired login as a backend failure that names the fix', async () => {
      const world = createWorld({
        keys: [],
        listFailure: { kind: 'failed', code: undefined, detail: 'Token has expired', isLoginFailure: true },
      });

      await expect(world.route.plan(createContext())).resolves.toStrictEqual({
        failure: {
          kind: 'backend',
          reason:
            'could not list the keys of user app-ses: Token has expired; run aws sso login --profile admin, ' +
            'then run the command again',
          step: 'list-keys',
        },
        ok: false,
      });
    });

    it('reports a missing aws as a backend failure', async () => {
      const world = createWorld({ keys: [], listFailure: { kind: 'missing' } });

      await expect(world.route.plan(createContext())).resolves.toMatchObject({
        failure: { kind: 'backend', step: 'list-keys' },
      });
    });
  });

  describe('create', () => {
    it('creates a key whose ID is its username and records the stored key as pending', async () => {
      const world = createWorld({ keys: [STORED_KEY] });

      const created = await world.route.create(createContext());

      expect(created).toStrictEqual({
        data: { id: 'AKIANEW1', pendingEntry: STORED_KEY, username: 'AKIANEW1', value: 'secret-AKIANEW1' },
        ok: true,
      });
      expect(world.keys).toStrictEqual([STORED_KEY, 'AKIANEW1']);
    });

    it('creates nothing when the checks refuse', async () => {
      const world = createWorld({ keys: [STORED_KEY, 'AKIASTRAY'] });

      await expect(world.route.create(createContext())).resolves.toMatchObject({ ok: false });
      expect(world.events).not.toContain('createAccessKey app-ses');
    });

    it('reports a refused creation as failed', async () => {
      const world = createWorld({ createFailure: DENIED, keys: [STORED_KEY] });

      await expect(world.route.create(createContext())).resolves.toStrictEqual({
        failure: { kind: 'failed', reason: 'could not create a key for user app-ses: denied', step: 'create-key' },
        ok: false,
      });
    });
  });

  describe('prove', () => {
    it('sends from the from setting with the new key, and is refused from another address', async () => {
      const world = createWorld({ keys: [STORED_KEY] });

      const proved = await world.route.prove({ username: 'AKIANEW1', value: 'secret' }, createContext());

      expect(proved).toStrictEqual({ data: undefined, ok: true });
      expect(world.events.filter((event) => event.startsWith('send'))).toStrictEqual([
        'send AKIANEW1 from sign-in@example.com',
        'send AKIANEW1 from thor-aws-proof@example.com',
      ]);
    });

    it('fails when the key may send from another address', async () => {
      const world = createWorld({ keys: [STORED_KEY], sendsFromAnyAddress: true });

      await expect(
        world.route.prove({ username: 'AKIANEW1', value: 'secret' }, createContext()),
      ).resolves.toStrictEqual({
        failure: {
          kind: 'failed',
          reason: 'the key could send from thor-aws-proof@example.com, so the policy does not limit the From address',
          step: 'prove',
        },
        ok: false,
      });
    });

    it('fails a credential without its key ID', async () => {
      const proved = await createWorld({ keys: [] }).route.prove({ value: 'secret' }, createContext());

      expect(proved).toMatchObject({ failure: { step: 'prove' }, ok: false });
    });
  });

  describe('deleteSuccessor', () => {
    it('deletes only the successor', async () => {
      const world = createWorld({ keys: [STORED_KEY, 'AKIANEW1'] });

      const deleted = await world.route.deleteSuccessor(
        { id: 'AKIANEW1', pendingEntry: STORED_KEY, username: 'AKIANEW1', value: 'secret' },
        createContext(),
      );

      expect(deleted).toStrictEqual({ data: undefined, ok: true });
      expect(world.keys).toStrictEqual([STORED_KEY]);
    });
  });

  describe('describePending', () => {
    it("reports each pending key's creation and last-use dates in UTC, and an unlisted key as gone", async () => {
      const world = createWorld({
        createdAt: { AKIAOLD: '2026-11-01T23:30:00-05:00' },
        keys: [STORED_KEY, 'AKIAOLD', 'AKIAUNUSED'],
        lastUsedAt: { AKIAOLD: '2026-12-20T10:00:00+00:00' },
      });

      const described = await world.route.describePending(['AKIAOLD', 'AKIAUNUSED', 'AKIAGONE'], createContext());

      expect(described).toStrictEqual({
        data: [
          {
            createdOn: '2026-11-02',
            expiresOn: null,
            id: 'AKIAOLD',
            lastUsedOn: '2026-12-20',
            name: null,
            status: 'pending',
          },
          {
            createdOn: '2026-12-01',
            expiresOn: null,
            id: 'AKIAUNUSED',
            lastUsedOn: null,
            name: null,
            status: 'pending',
          },
          { createdOn: null, expiresOn: null, id: 'AKIAGONE', lastUsedOn: null, name: null, status: 'gone' },
        ],
        ok: true,
      });
    });
  });

  describe('revoke', () => {
    it('deletes a pending key', async () => {
      const world = createWorld({ keys: [STORED_KEY, 'AKIAOLD'] });

      await expect(world.route.revoke('AKIAOLD', createContext())).resolves.toStrictEqual({
        data: 'revoked',
        ok: true,
      });
      expect(world.keys).toStrictEqual([STORED_KEY]);
    });

    it('refuses the key that the item stores, without calling AWS', async () => {
      const world = createWorld({ keys: [STORED_KEY] });

      await expect(world.route.revoke(STORED_KEY, createContext())).resolves.toStrictEqual({
        failure: { kind: 'failed', reason: 'key AKIASTORED is the one that "ses-key" stores', step: 'check-key' },
        ok: false,
      });
      expect(world.events).toStrictEqual(['client admin ca-central-1']);
    });

    it('reports a key that IAM no longer lists as gone, deleting nothing', async () => {
      const world = createWorld({ keys: [STORED_KEY] });

      await expect(world.route.revoke('AKIAGONE', createContext())).resolves.toStrictEqual({ data: 'gone', ok: true });
      expect(world.events).not.toContain('deleteAccessKey AKIAGONE');
    });

    it('reports a refused deletion as failed', async () => {
      const world = createWorld({ deleteFailure: DENIED, keys: [STORED_KEY, 'AKIAOLD'] });

      await expect(world.route.revoke('AKIAOLD', createContext())).resolves.toMatchObject({
        failure: { kind: 'failed', reason: 'could not delete key AKIAOLD: denied', step: 'delete-key' },
      });
    });
  });

  describe('firstIssue', () => {
    it("plans the user's keys as the entries pending revocation, reading IAM only", async () => {
      const world = createWorld({ keys: ['AKIAOLD'] });

      const plan = await world.route.firstIssue.plan(createIssueContext());

      expect(plan).toStrictEqual({ data: { pendingEntries: ['AKIAOLD'] }, ok: true });
      expect(world.events).toStrictEqual(['client admin ca-central-1', 'getUser app-ses', 'listAccessKeys app-ses']);
    });

    it('creates a key, returning its ID as the username and the other keys as pending revocation', async () => {
      const world = createWorld({ keys: ['AKIAOLD'] });

      const issued = await world.route.firstIssue.issue(createIssueContext());

      expect(issued).toStrictEqual({
        data: { id: 'AKIANEW1', pendingEntries: ['AKIAOLD'], username: 'AKIANEW1', value: 'secret-AKIANEW1' },
        ok: true,
      });
      expect(world.keys).toStrictEqual(['AKIAOLD', 'AKIANEW1']);
    });

    it('records nothing as pending for a user without keys', async () => {
      const issued = await createWorld({ keys: [] }).route.firstIssue.issue(createIssueContext());

      expect(issued).toMatchObject({ data: { id: 'AKIANEW1', pendingEntries: [] }, ok: true });
    });

    it('names each missing setting and the flag that passes it', async () => {
      const world = createWorld({ keys: [] });

      const issued = await world.route.firstIssue.issue(
        createIssueContext({ profile: 'admin', region: 'ca-central-1' }),
      );

      expect(issued).toStrictEqual({
        failure: {
          kind: 'failed',
          reason: '"ses-key" lacks the settings user, from; pass each with --setting <name>=<value>',
          step: 'read-settings',
        },
        ok: false,
      });
      expect(world.events).toStrictEqual([]);
    });

    it('refuses an invalid identity setting', async () => {
      const issued = await createWorld({ keys: [] }).route.firstIssue.issue(
        createIssueContext({ ...SETTINGS, identity: 'me@example.com' }),
      );

      expect(issued).toMatchObject({ failure: { step: 'read-settings' }, ok: false });
    });

    it('refuses a user that does not exist, naming the command that creates it', async () => {
      const world = createWorld({ keys: [], userAbsent: true });

      const issued = await world.route.firstIssue.issue(createIssueContext());

      expect(issued).toStrictEqual({
        failure: {
          kind: 'failed',
          reason: 'user app-ses does not exist; create it with thor-aws ses provision-sender',
          step: 'read-user',
        },
        ok: false,
      });
      expect(world.events).not.toContain('createAccessKey app-ses');
    });

    it('fails at read-user when IAM refuses the read', async () => {
      const issued = await createWorld({ getUserFailure: DENIED, keys: [] }).route.firstIssue.plan(
        createIssueContext(),
      );

      expect(issued).toMatchObject({ failure: { kind: 'failed', step: 'read-user' }, ok: false });
    });

    it('refuses a user that holds two keys, naming both, and creates nothing', async () => {
      const world = createWorld({ keys: ['AKIAONE', 'AKIATWO'] });

      const issued = await world.route.firstIssue.issue(createIssueContext());

      expect(issued).toStrictEqual({
        failure: {
          kind: 'failed',
          reason:
            'user app-ses already holds two keys, AKIAONE and AKIATWO, the most that IAM allows; ' +
            'delete the key that no app uses, then run the command again',
          step: 'check-keys',
        },
        ok: false,
      });
      expect(world.events).not.toContain('createAccessKey app-ses');
    });

    it('fails at create-key when IAM refuses the creation', async () => {
      const issued = await createWorld({ createFailure: DENIED, keys: [] }).route.firstIssue.issue(
        createIssueContext(),
      );

      expect(issued).toMatchObject({ failure: { kind: 'failed', step: 'create-key' }, ok: false });
    });
  });
});

// region | Helpers

/** The state and failures with which an in-memory IAM user starts. */
interface WorldSeed {
  readonly createdAt?: Readonly<Record<string, string>>;
  readonly createFailure?: AwsFailure;
  readonly deleteFailure?: AwsFailure;
  readonly getUserFailure?: AwsFailure;
  readonly keys: readonly string[];
  readonly lastUsedAt?: Readonly<Record<string, string>>;
  readonly listFailure?: AwsFailure;
  /** Whether a send from an address other than the from setting succeeds. */
  readonly sendsFromAnyAddress?: boolean;
  /** Whether IAM reports that the user does not exist. */
  readonly userAbsent?: boolean;
}

/** Builds the context of a step for the item `ses-key`, whose metadata the overrides change; `undefined` clears one. */
function createContext(
  overrides: { readonly [Key in keyof StoredMetadata]?: StoredMetadata[Key] | undefined } = {},
): RouteContext {
  const settings = 'settings' in overrides ? overrides.settings : SETTINGS;
  const username = 'username' in overrides ? overrides.username : STORED_KEY;
  const { pendingRevocation } = overrides;
  const metadata: StoredMetadata = {
    ...(pendingRevocation !== undefined && { pendingRevocation }),
    ...(settings !== undefined && { settings }),
    ...(username !== undefined && { username }),
  };

  return {
    creatingValue: 'unused',
    effects: { now: () => new Date('2026-12-24T00:00:00Z'), sleep: () => Promise.resolve() },
    secret: 'ses-key',
    stored: { metadata, value: 'stored-secret' },
  };
}

/** Builds the context of a first-issue step for the item `ses-key` with the given settings. */
function createIssueContext(settings: Readonly<Record<string, string>> = SETTINGS): IssueContext {
  return {
    effects: { now: () => new Date('2026-12-24T00:00:00Z'), sleep: () => Promise.resolve() },
    secret: 'ses-key',
    settings,
  };
}

/** Creates the route over an in-memory IAM user, recording each call that the route makes. */
function createWorld(seed: WorldSeed): {
  events: string[];
  readonly keys: string[];
  route: ReturnType<typeof createSesRoute>;
} {
  const events: string[] = [];
  let keys = [...seed.keys];
  let created = 0;
  const unexpected = (): never => {
    throw new Error('Unexpected call');
  };

  const aws: AwsClient = {
    createAccessKey(user) {
      events.push(`createAccessKey ${user}`);
      if (seed.createFailure !== undefined) return seed.createFailure;
      created += 1;
      const accessKeyId = `AKIANEW${created}`;
      keys.push(accessKeyId);
      return { kind: 'ok', accessKey: { accessKeyId, secretAccessKey: `secret-${accessKeyId}` } };
    },
    createUser: unexpected,
    deleteAccessKey(_user, accessKeyId): AwsOutcome {
      events.push(`deleteAccessKey ${accessKeyId}`);
      if (seed.deleteFailure !== undefined) return seed.deleteFailure;
      keys = keys.filter((id) => id !== accessKeyId);
      return { kind: 'ok' };
    },
    getAccessKeyLastUsed(accessKeyId) {
      events.push(`getAccessKeyLastUsed ${accessKeyId}`);
      return keys.includes(accessKeyId)
        ? { kind: 'ok', lastUsedAt: seed.lastUsedAt?.[accessKeyId] }
        : { kind: 'absent' };
    },
    getAccountId: unexpected,
    getUser(user) {
      events.push(`getUser ${user}`);
      if (seed.getUserFailure !== undefined) return seed.getUserFailure;
      return seed.userAbsent === true ? { kind: 'absent' } : { kind: 'found', tags: {} };
    },
    getUserPolicy: unexpected,
    listAccessKeyIds: unexpected,
    listAccessKeys(user) {
      events.push(`listAccessKeys ${user}`);
      if (seed.listFailure !== undefined) return seed.listFailure;
      const accessKeys: AccessKeyListing[] = keys.map((accessKeyId) => ({
        accessKeyId,
        createdAt: seed.createdAt?.[accessKeyId] ?? '2026-12-01T08:00:00+00:00',
      }));
      return { kind: 'ok', accessKeys };
    },
    putUserPolicy: unexpected,
    sendProofEmail({ accessKey, from }) {
      events.push(`send ${accessKey.accessKeyId} from ${from}`);
      if (from === SETTINGS.from || seed.sendsFromAnyAddress === true) return { kind: 'ok' };
      return { kind: 'failed', code: 'AccessDeniedException', detail: 'denied', isLoginFailure: false };
    },
    tagUser: unexpected,
  };

  const route = createSesRoute({
    createAwsClient({ profile, region }) {
      events.push(`client ${profile} ${region}`);
      return aws;
    },
    env: {},
  });

  return {
    events,
    get keys() {
      return keys;
    },
    route,
  };
}

// endregion | Helpers
