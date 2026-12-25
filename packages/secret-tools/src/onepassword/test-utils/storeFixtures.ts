import { isRecord } from '@williamthorsen/toolbelt.objects';

import { createOnePasswordStore } from '../createOnePasswordStore.ts';
import { createFakeItem, createFakeOp, type FakeItem, type FakeOp, type FakeOpOptions } from './createFakeOp.ts';

/** Creates a store over a fake vault named `work`; the `vault` option names the vault that the fake holds instead. */
export function createStore(options: FakeOpOptions = {}): {
  op: FakeOp;
  store: ReturnType<typeof createOnePasswordStore>;
} {
  const op = createFakeOp(options);

  return { op, store: createOnePasswordStore({ resolveToken: () => TOKEN, runOp: op.runOp, vault: 'work' }) };
}

/** The message with which the store refuses the two items that `duplicated` builds. */
export const DUPLICATE_MESSAGE =
  '1Password: 2 items in the vault "work" have the title "token:me". Rename or remove all but one.';

/** Builds two items that have the queried title. */
export function duplicated(): FakeItem[] {
  return [
    createFakeItem({ credential: SECRET, id: 'id-1', title: TITLE }),
    createFakeItem({ credential: 'another', id: 'id-2', title: TITLE }),
  ];
}

/** The value of the `username` field in the recorded items of the fixtures. */
export const FIXTURE_USERNAME = 'probe-user';

/** Builds an item whose ID is derived from its title, with the consumers that it is given. */
export function present(
  title: string,
  credential = SECRET,
  consumers: ReadonlyArray<{ address: string; record?: string }> = [],
): FakeItem {
  return createFakeItem({ consumers, credential, id: `id-${title}`, title });
}

/** Builds an item with an expiry and every metadata value, whose ID is derived from its title. */
export function presentWithMetadata(title: string): FakeItem {
  return createFakeItem({ credential: SECRET, id: `id-${title}`, title, withMetadata: true });
}

export const QUERY = { account: 'me', service: 'token' };

/** Returns an item's fields that are objects. */
export function readFixtureFields(item: FakeItem): Array<Record<string, unknown>> {
  const fields = item['fields'];

  return Array.isArray(fields) ? fields.filter(isRecord) : [];
}

export const SECRET = 'SENTINEL-7f3a';

/** The title that `QUERY` names. */
export const TITLE = 'token:me';

export const TOKEN = 'ops_token';
