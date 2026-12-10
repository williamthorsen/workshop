import fs from 'node:fs';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { createPendingKeyStore, type PendingKey, resolvePendingKeyDir } from '../createPendingKeyStore.ts';

const PENDING: PendingKey = {
  accessKeyId: 'AKIANEW',
  from: 'sign-in@example.com',
  identity: 'example.com',
  project: 'app',
  region: 'ca-central-1',
  scope: undefined,
  secretAccessKey: 'secret',
};

describe(createPendingKeyStore, () => {
  it('writes a key readable only by the owner, in a directory only the owner can enter, and reads it back', () => {
    using tree = createTempTree({});
    const store = createPendingKeyStore(tree.resolve('state/pending-keys'));

    expect(store.write('admin@org', 'app-ses', PENDING)).toStrictEqual({ kind: 'ok' });

    const filePath = store.resolvePath('admin@org', 'app-ses');
    expect(filePath).toBe(tree.resolve('state/pending-keys/admin@org--app-ses.json'));
    expect(fs.statSync(filePath).mode & 0o777).toBe(0o600);
    expect(fs.statSync(tree.resolve('state/pending-keys')).mode & 0o777).toBe(0o700);
    expect(store.read('admin@org', 'app-ses')).toStrictEqual({ kind: 'found', pending: { ...PENDING } });
  });

  it('reports a missing file as absent, and a deleted one likewise', () => {
    using tree = createTempTree({});
    const store = createPendingKeyStore(tree.resolve('pending-keys'));
    store.write('admin', 'app-ses', PENDING);

    expect(store.delete('admin', 'app-ses')).toStrictEqual({ kind: 'ok' });
    expect(store.read('admin', 'app-ses')).toStrictEqual({ kind: 'absent' });
  });

  it('reports a file that does not hold a pending key as a failure', () => {
    using tree = createTempTree({ 'pending-keys/admin--app-ses.json': '{"accessKeyId":"AKIANEW"}' });

    expect(createPendingKeyStore(tree.resolve('pending-keys')).read('admin', 'app-ses')).toMatchObject({
      kind: 'failed',
    });
  });

  it('replaces a path separator in a profile or user name', () => {
    expect(createPendingKeyStore('/state').resolvePath('a/b', 'c')).toBe('/state/a_b--c.json');
  });
});

describe(resolvePendingKeyDir, () => {
  it('uses XDG_STATE_HOME when it is set, and ~/.local/state otherwise', () => {
    expect(resolvePendingKeyDir({ XDG_STATE_HOME: '/xdg' }, '/home/me')).toBe('/xdg/thor-aws/pending-keys');
    expect(resolvePendingKeyDir({}, '/home/me')).toBe('/home/me/.local/state/thor-aws/pending-keys');
  });
});
