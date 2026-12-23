import { readFileSync } from 'node:fs';

import { isRecord } from '@williamthorsen/toolbelt.objects';

import type { OpOptions, OpResult, RunOp } from '../runOp.ts';

/**
 * Creates an in-memory 1Password vault behind a `runOp`, which answers the `op` commands that the store and `auth`
 * run with the JSON shapes and the error lines captured from `op` 2.44.0 in `fixtures/`. It records every call, and
 * it throws on a command that it does not know, which is a defect of the caller.
 */
export function createFakeOp({ failures = {}, items = [], vault = FAKE_VAULT }: FakeOpOptions = {}): FakeOp {
  const stored: FakeItem[] = items.map((item) => ({ ...item }));
  const calls: FakeOpCall[] = [];
  let createdCount = 0;

  function findById(id: string | undefined): FakeItem | undefined {
    return stored.find((item) => item['id'] === id);
  }

  function answer(args: readonly string[], stdin: string | undefined): OpResult {
    const [noun, verb] = args;
    const command = `${noun} ${verb}`;
    const forced = failures[command];
    if (forced !== undefined) return { status: forced.status, stderr: forced.stderr, stdout: '' };

    const named = command === 'vault get' ? args[2] : args[args.indexOf('--vault') + 1];
    if (named !== vault)
      return fail(`"${named}" isn't a vault in this account. Specify the vault with its ID or name.`);

    if (command === 'vault get') return succeed({ ...readFixture('vault.json'), name: vault, items: stored.length });
    if (command === 'item list') return succeed(stored.map(summarizeItem));
    if (command === 'item create') {
      if (args.at(-1) !== '-' || stdin === undefined) return fail("provide the item category with '--category' flag");
      createdCount += 1;
      const created: FakeItem = {
        ...parseItem(stdin),
        id: `created${String(createdCount).padStart(19, '0')}`,
        version: 1,
      };
      stored.push(created);

      return succeed(created);
    }

    const item = findById(args[2]);
    if (item === undefined) {
      return fail(
        `"${args[2]}" isn't an item in the "${vault}" vault. Specify the item with its UUID, name, or domain.`,
      );
    }
    if (command === 'item get') return succeed(item);
    if (command === 'item delete') {
      stored.splice(stored.indexOf(item), 1);

      return { status: 0, stderr: '', stdout: '' };
    }
    if (command === 'item edit' && stdin !== undefined) {
      const edited: FakeItem = { ...parseItem(stdin), id: item['id'], version: Number(item['version'] ?? 1) + 1 };
      stored[stored.indexOf(item)] = edited;

      return succeed(edited);
    }

    throw new Error(`The fake op does not know the command: op ${args.join(' ')}`);
  }

  return {
    calls,
    items: stored,
    runOp: (args, options) => {
      calls.push({ args, options });

      return answer(args, options.stdin);
    },
  };
}

/**
 * Builds an API Credential item in the shape that `op item get` prints, with a note, a username, a custom section, and
 * a tag beside the credential, so that a test can assert that an edit keeps them. With `withMetadata`, the item also
 * has an expiry and the `metadata` section's issuer, renewal URL, and scope. Each of `consumers` becomes a field of
 * a `consumers` section, with the label and the value as given, so that a test can build a label or a record that
 * `thor-secret` would not write.
 */
export function createFakeItem({
  consumers = [],
  credential,
  id,
  title,
  withMetadata = false,
}: {
  consumers?: ReadonlyArray<{ address: string; record?: string }>;
  credential: string;
  id: string;
  title: string;
  withMetadata?: boolean;
}): FakeItem {
  const fixture = readFixture(withMetadata ? 'item-with-metadata.json' : 'item.json');
  const fields = Array.isArray(fixture['fields']) ? fixture['fields'] : [];
  const sections: unknown[] = Array.isArray(fixture['sections']) ? fixture['sections'] : [];
  const item: FakeItem = {
    ...fixture,
    id,
    title,
    fields: [
      ...fields.map((field: unknown) =>
        isRecord(field) && field['id'] === 'credential' ? { ...field, value: credential } : field,
      ),
      ...consumers.map(({ address, record = '' }, index) => ({
        id: `consumerfield${String(index).padStart(13, '0')}`,
        section: CONSUMERS_SECTION,
        type: 'STRING',
        label: address,
        value: record,
      })),
    ],
  };

  return consumers.length === 0 ? item : { ...item, sections: [...sections, CONSUMERS_SECTION] };
}

/** The vault that the fake holds when a test does not name one. */
export const FAKE_VAULT = 'work';

/** An in-memory vault with what it recorded. */
export interface FakeOp {
  /** Every run of `op`, in order, with its arguments, its stdin, and its token. */
  readonly calls: readonly FakeOpCall[];
  /** The items that the vault holds now. */
  readonly items: readonly FakeItem[];
  readonly runOp: RunOp;
}

/** One recorded run of `op`. */
export interface FakeOpCall {
  readonly args: readonly string[];
  readonly options: OpOptions;
}

/** An item as `op` prints it. */
export type FakeItem = Record<string, unknown>;

/** What a test sets up in the fake. */
export interface FakeOpOptions {
  /** A forced failure per command, keyed as `item list` or `vault get`. */
  readonly failures?: Readonly<Record<string, { readonly status: number; readonly stderr: string }>>;
  readonly items?: readonly FakeItem[];
  readonly vault?: string;
}

// region | Helpers

/** The section of the consumers, as `op item get` prints a section. */
const CONSUMERS_SECTION = { id: 'consumers', label: 'Consumers' } as const;

/** Renders a failure as `op` logs one: exit 1, with the tag and the timestamp before the message. */
function fail(message: string): OpResult {
  return { status: 1, stderr: `[ERROR] 2026/12/23 05:00:56 ${message}\n`, stdout: '' };
}

/** Parses the item JSON that a command received on stdin. */
function parseItem(stdin: string): FakeItem {
  const parsed: unknown = JSON.parse(stdin);
  if (!isRecord(parsed)) throw new Error('The fake op received stdin that is not an item.');

  return parsed;
}

/** Reads a captured fixture, which is a JSON object. */
function readFixture(name: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));
  if (!isRecord(parsed)) throw new Error(`The fixture ${name} is not an object.`);

  return parsed;
}

/** Renders a successful run that prints JSON. */
function succeed(output: unknown): OpResult {
  return { status: 0, stderr: '', stdout: `${JSON.stringify(output, undefined, 2)}\n` };
}

/** Reduces an item to the keys that `op item list` prints, which leave out the fields. */
function summarizeItem(item: FakeItem): FakeItem {
  const { fields: _fields, sections: _sections, ...summary } = item;

  return summary;
}

// endregion | Helpers
