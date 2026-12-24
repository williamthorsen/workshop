import { describe, expect, it } from 'vitest';

import {
  createFakeVercelApi,
  createFakeVercelToken,
  FAKE_VERCEL_NOW,
  type FakeVercelApiOptions,
} from '../test-utils/createFakeVercelApi.ts';
import { createSuccessorToken, createVercelTokenApi } from '../vercelTokens.ts';

const DAY = 24 * 60 * 60 * 1000;
const CREATOR = 'vcp_CREATORvalue-111111';
const OLD = 'vcp_OLDvalue-222222';
const BASE = 'https://api.example.test';

describe(createSuccessorToken, () => {
  it('creates a successor with the old token name and lifetime, authenticated by the creating token', async () => {
    const { fake, result } = await rotate({
      tokens: [creator(), createFakeVercelToken({ id: 'tok_old', name: 'ci-deploy', value: OLD })],
    });

    expect(result).toMatchObject({
      ok: true,
      oldTokenId: 'tok_old',
      token: { name: 'ci-deploy', scopes: [{ type: 'user' }] },
    });
    expect(fake.requests.every(({ bearer }) => bearer === CREATOR)).toBe(true);
    const create = fake.requests.find(({ method }) => method === 'POST');
    expect(create).toMatchObject({ body: { expiresAt: FAKE_VERCEL_NOW + 30 * DAY, name: 'ci-deploy' }, query: '' });
  });

  it('copies a team scope through the teamId query', async () => {
    const team = createFakeVercelToken({
      id: 'tok_old',
      scopes: [{ teamId: 'team_1', type: 'team' }],
      teamId: 'team_1',
      value: OLD,
    });
    const { fake, result } = await rotate({ tokens: [creator(), team] });

    expect(result).toMatchObject({ ok: true, token: { scopes: [{ teamId: 'team_1', type: 'team' }] } });
    expect(fake.requests.find(({ method }) => method === 'POST')?.query).toBe('?teamId=team_1');
  });

  it('copies a project scope through the teamId query and the projectId field', async () => {
    const project = createFakeVercelToken({
      id: 'tok_old',
      projectId: 'prj_1',
      scope: 'project-only',
      scopes: [{ teamId: 'team_1', type: 'team' }],
      teamId: 'team_1',
      value: OLD,
    });
    const { fake, result } = await rotate({ tokens: [creator(), project] });

    expect(result).toMatchObject({ ok: true, token: { projectId: 'prj_1', scope: 'project-only' } });
    expect(fake.requests.find(({ method }) => method === 'POST')).toMatchObject({
      body: { projectId: 'prj_1' },
      query: '?teamId=team_1',
    });
  });

  it('creates a successor without an expiry for a token without one', async () => {
    const { fake } = await rotate({
      tokens: [creator(), createFakeVercelToken({ expiresAt: undefined, id: 'tok_old', value: OLD })],
    });

    expect(fake.requests.find(({ method }) => method === 'POST')?.body).not.toHaveProperty('expiresAt');
  });

  it('lets a token with the user scope create its own successor', async () => {
    const { result } = await rotate({ tokens: [createFakeVercelToken({ id: 'tok_old', value: OLD })] }, OLD);

    expect(result).toMatchObject({ ok: true, oldTokenId: 'tok_old' });
  });

  it('finds the old token on a later page of the list', async () => {
    const others = ['a', 'b', 'c'].map((id) =>
      createFakeVercelToken({ id: `tok_${id}`, value: `vcp_${id}value-00000${id}` }),
    );
    const { result } = await rotate({
      pageSize: 2,
      tokens: [creator(), ...others, createFakeVercelToken({ id: 'tok_old', value: OLD })],
    });

    expect(result).toMatchObject({ ok: true, oldTokenId: 'tok_old' });
  });

  it('refuses a creating token without the user scope before it lists or creates anything', async () => {
    const team = createFakeVercelToken({
      id: 'tok_creator',
      scopes: [{ teamId: 'team_1', type: 'team' }],
      value: CREATOR,
    });
    const { fake, result } = await rotate({ tokens: [team, createFakeVercelToken({ id: 'tok_old', value: OLD })] });

    expect(result).toMatchObject({ kind: 'refusal', ok: false, step: 'check-creating-token' });
    expect(fake.requests).toHaveLength(1);
  });

  it('refuses when the account does not list the stored token', async () => {
    const { result } = await rotate({ tokens: [creator()] });

    expect(result).toMatchObject({ kind: 'refusal', ok: false, step: 'find-old-token' });
  });

  it('refuses when two tokens match the stored token prefix and suffix, creating nothing', async () => {
    const twins = ['tok_1', 'tok_2'].map((id) => createFakeVercelToken({ id, value: OLD }));
    const { fake, result } = await rotate({ tokens: [creator(), ...twins] });

    expect(result).toMatchObject({
      ok: false,
      reason: "2 of the account's tokens match the stored token's prefix and suffix",
    });
    expect(fake.requests.some(({ method }) => method === 'POST')).toBe(false);
  });

  it.each([
    ['an unknown scope value', { scope: 'sudo' }],
    ['two scopes', { scopes: [{ type: 'user' }, { teamId: 'team_1', type: 'team' }] }],
    ['a project without the project-only scope', { projectId: 'prj_1', scopes: [{ teamId: 'team_1', type: 'team' }] }],
  ])('refuses to copy %s rather than widen it', async (_label, overrides) => {
    const { fake, result } = await rotate({
      tokens: [creator(), createFakeVercelToken({ id: 'tok_old', value: OLD, ...overrides })],
    });

    expect(result).toMatchObject({ kind: 'refusal', ok: false, step: 'copy-scope' });
    expect(fake.requests.some(({ method }) => method === 'POST')).toBe(false);
  });

  it('reports a refused creation by the step and Vercel message', async () => {
    const { result } = await rotate({
      failures: { 'POST /v3/user/tokens': { message: 'Rate limited', status: 429 } },
      tokens: [creator(), createFakeVercelToken({ id: 'tok_old', value: OLD })],
    });

    expect(result).toStrictEqual({
      kind: 'failed',
      ok: false,
      reason: "Vercel's API answered 429: Rate limited",
      step: 'create-token',
    });
  });

  it('reports a creating token that Vercel does not accept as unauthorized', async () => {
    const { result } = await rotate({ tokens: [createFakeVercelToken({ id: 'tok_old', value: OLD })] });

    expect(result).toMatchObject({ kind: 'unauthorized', ok: false, step: 'read-creating-token' });
  });
});

describe(createVercelTokenApi, () => {
  it('reports an API that cannot be reached as unreachable', async () => {
    const api = createVercelTokenApi({
      baseUrl: BASE,
      fetch: () => Promise.reject(new TypeError('fetch failed')),
    });

    await expect(api.readCurrentToken(CREATOR)).resolves.toStrictEqual({
      ok: false,
      failure: { detail: "Vercel's API could not be reached (fetch failed)", kind: 'unreachable' },
    });
  });

  it('withholds an error message that quotes the token', async () => {
    const api = createVercelTokenApi({
      baseUrl: BASE,
      fetch: () => Promise.resolve(Response.json({ error: { message: `bad token ${CREATOR}` } }, { status: 400 })),
    });

    const result = await api.readCurrentToken(CREATOR);
    expect(result).toStrictEqual({ ok: false, failure: { detail: "Vercel's API answered 400", kind: 'failed' } });
  });

  it('lists each token with its last use, and without one for a token that Vercel reports unused', async () => {
    const fake = createFakeVercelApi({
      tokens: [creator(), createFakeVercelToken({ activeAt: FAKE_VERCEL_NOW, id: 'tok_old', value: OLD })],
    });
    const api = createVercelTokenApi({ baseUrl: BASE, fetch: fake.fetch });

    const listed = await api.listTokens(CREATOR);
    expect(listed.ok && listed.data.map(({ activeAt, id }) => ({ activeAt, id }))).toStrictEqual([
      { activeAt: undefined, id: 'tok_creator' },
      { activeAt: FAKE_VERCEL_NOW, id: 'tok_old' },
    ]);
  });

  it('deletes a token by its ID', async () => {
    const fake = createFakeVercelApi({ tokens: [creator(), createFakeVercelToken({ id: 'tok_old', value: OLD })] });
    const api = createVercelTokenApi({ baseUrl: BASE, fetch: fake.fetch });

    await expect(api.deleteToken(CREATOR, 'tok_old')).resolves.toStrictEqual({ ok: true, data: undefined });
    expect(fake.tokens.find(({ id }) => id === 'tok_old')?.deleted).toBe(true);
  });
});

// region | Helpers

/** Builds the creating token, with the user scope. */
function creator() {
  return createFakeVercelToken({ id: 'tok_creator', value: CREATOR });
}

/** Runs `createSuccessorToken` for the token whose value is `OLD` against a fake API holding `options.tokens`. */
async function rotate(options: FakeVercelApiOptions, creatingToken = CREATOR) {
  const fake = createFakeVercelApi(options);
  const api = createVercelTokenApi({ baseUrl: BASE, fetch: fake.fetch });
  const result = await createSuccessorToken({
    api,
    creatingToken,
    now: () => new Date(FAKE_VERCEL_NOW),
    oldValue: OLD,
  });

  return { fake, result };
}

// endregion | Helpers
