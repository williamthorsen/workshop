import { describe, expect, it } from 'vitest';

import {
  addConsumerField,
  fingerprintValue,
  formatPushRecord,
  parsePushRecord,
  readConsumers,
  removeConsumerField,
  setPushRecord,
} from '../secretConsumers.ts';
import { createFakeItem, type FakeItem } from '../test-utils/createFakeOp.ts';

const GITHUB = 'github:owner/repo/TOKEN';
const VERCEL = 'vercel:team/project/TOKEN';
const RECORD = '2026-12-23T12:00:00Z sha256:0123456789abcdef';
const CONSUMERS_SECTION = { id: 'consumers', label: 'Consumers' };

describe(addConsumerField, () => {
  it('adds the section and an unpushed field, keeping every other field, section, and tag', () => {
    const item = buildItem({ withMetadata: true });

    const edited = addConsumerField(item, GITHUB);

    expect(edited).toStrictEqual({
      ...item,
      fields: [...readList(item, 'fields'), { section: CONSUMERS_SECTION, type: 'STRING', label: GITHUB, value: '' }],
      sections: [...readList(item, 'sections'), CONSUMERS_SECTION],
    });
  });

  it('adds a field to an existing section without adding the section again', () => {
    const item = buildItem({ consumers: [{ address: GITHUB }] });

    const edited = addConsumerField(item, VERCEL);

    expect(edited['sections']).toStrictEqual(item['sections']);
    expect(readConsumers(edited).map(({ address }) => address)).toStrictEqual([GITHUB, VERCEL]);
  });

  it('returns an item that already has the consumer unchanged, with its push record', () => {
    const item = buildItem({ consumers: [{ address: GITHUB, record: RECORD }] });

    expect(addConsumerField(item, GITHUB)).toBe(item);
  });

  it('does not take a field of the same label in another section for the consumer', () => {
    const item = buildItem();
    const withLookalike = { ...item, fields: [...readList(item, 'fields'), { type: 'STRING', label: GITHUB }] };

    expect(readConsumers(addConsumerField(withLookalike, GITHUB))).toHaveLength(1);
  });
});

describe(removeConsumerField, () => {
  it('removes the consumer and keeps every other field and the section', () => {
    const item = buildItem({ consumers: [{ address: GITHUB }, { address: VERCEL }], withMetadata: true });

    const edited = removeConsumerField(item, GITHUB);

    expect(readConsumers(edited).map(({ address }) => address)).toStrictEqual([VERCEL]);
    expect(edited['sections']).toStrictEqual(item['sections']);
    expect(readList(edited, 'fields')).toStrictEqual(
      readList(item, 'fields').filter((field) => field['label'] !== GITHUB),
    );
  });

  it('keeps the section when its last consumer is removed', () => {
    const item = buildItem({ consumers: [{ address: GITHUB }] });

    const edited = removeConsumerField(item, GITHUB);

    expect(readConsumers(edited)).toStrictEqual([]);
    expect(edited['sections']).toStrictEqual(item['sections']);
  });

  it('removes a field whose label is not a valid address', () => {
    const item = buildItem({ consumers: [{ address: 'typed in the app' }] });

    expect(readConsumers(removeConsumerField(item, 'typed in the app'))).toStrictEqual([]);
  });

  it('matches the label exactly', () => {
    const item = buildItem({ consumers: [{ address: GITHUB }] });

    expect(readConsumers(removeConsumerField(item, GITHUB.toLowerCase()))).toHaveLength(1);
  });
});

describe(readConsumers, () => {
  it('reads each consumer in the item order with its push record', () => {
    const item = buildItem({ consumers: [{ address: VERCEL, record: RECORD }, { address: GITHUB }] });

    expect(readConsumers(item)).toStrictEqual([
      { address: VERCEL, record: { fingerprint: '0123456789abcdef', pushedAt: '2026-12-23T12:00:00Z' } },
      { address: GITHUB, record: undefined },
    ]);
  });

  it('reads a field whose label is not a valid address', () => {
    const item = buildItem({ consumers: [{ address: 'typed in the app', record: 'pushed yesterday' }] });

    expect(readConsumers(item)).toStrictEqual([{ address: 'typed in the app', record: undefined }]);
  });

  it('reads a field without a value, which op prints for an empty field, as never pushed', () => {
    const item = buildItem();
    const field = { section: CONSUMERS_SECTION, type: 'STRING', label: GITHUB };
    const withField = { ...item, fields: [...readList(item, 'fields'), field], sections: [CONSUMERS_SECTION] };

    expect(readConsumers(withField)).toStrictEqual([{ address: GITHUB, record: undefined }]);
  });

  it('returns an empty list for an item without the section', () => {
    expect(readConsumers(buildItem({ withMetadata: true }))).toStrictEqual([]);
  });
});

describe(parsePushRecord, () => {
  it('parses a record that formatPushRecord writes', () => {
    const at = new Date('2026-12-23T12:34:56.789Z');

    expect(parsePushRecord(formatPushRecord({ at, fingerprint: 'fedcba9876543210' }))).toStrictEqual({
      fingerprint: 'fedcba9876543210',
      pushedAt: '2026-12-23T12:34:56Z',
    });
  });

  it('parses a time in the future', () => {
    expect(parsePushRecord('2099-01-01T00:00:00Z sha256:0123456789abcdef')).toBeDefined();
  });

  it.each([
    ['an empty value', ''],
    ['a value that is not a string', 42],
    ['a day that does not exist', '2026-02-30T12:00:00Z sha256:0123456789abcdef'],
    ['an hour that does not exist', '2026-12-23T25:00:00Z sha256:0123456789abcdef'],
    ['milliseconds', '2026-12-23T12:00:00.000Z sha256:0123456789abcdef'],
    ['an offset', '2026-12-23T12:00:00+00:00 sha256:0123456789abcdef'],
    ['uppercase hex', '2026-12-23T12:00:00Z sha256:0123456789ABCDEF'],
    ['a short fingerprint', '2026-12-23T12:00:00Z sha256:0123456789abcde'],
    ['another algorithm', '2026-12-23T12:00:00Z sha1:0123456789abcdef'],
    ['a trailing newline', `${RECORD}\n`],
  ])('reads %s as never pushed', (_label, value) => {
    expect(parsePushRecord(value)).toBeUndefined();
  });
});

describe(fingerprintValue, () => {
  it('returns the first 16 hex characters of the SHA-256 of the value', () => {
    expect(fingerprintValue('abc')).toBe('ba7816bf8f01cfea');
  });

  it('differs between values', () => {
    expect(fingerprintValue('one')).not.toBe(fingerprintValue('two'));
  });
});

describe(setPushRecord, () => {
  const AT = new Date('2026-12-23T15:00:00Z');

  it("sets the consumer's record and keeps every other field", () => {
    const item = createFakeItem({
      consumers: [{ address: GITHUB }, { address: VERCEL, record: RECORD }],
      credential: 'value',
      id: 'id-1',
      title: 'token',
    });

    const edited = setPushRecord(item, GITHUB, { at: AT, fingerprint: 'fedcba9876543210' });

    expect(readConsumers(edited)).toStrictEqual([
      { address: GITHUB, record: { fingerprint: 'fedcba9876543210', pushedAt: '2026-12-23T15:00:00Z' } },
      { address: VERCEL, record: parsePushRecord(RECORD) },
    ]);
    expect(edited['sections']).toStrictEqual(item['sections']);
  });

  it('leaves an item without the consumer unchanged', () => {
    const item = createFakeItem({ consumers: [{ address: VERCEL }], credential: 'value', id: 'id-1', title: 'token' });

    expect(readConsumers(setPushRecord(item, GITHUB, { at: AT, fingerprint: 'fedcba9876543210' }))).toStrictEqual(
      readConsumers(item),
    );
  });
});

// region | Helpers

/** Builds a fixture item with the options that a test names. */
function buildItem(options: Omit<Parameters<typeof createFakeItem>[0], 'credential' | 'id' | 'title'> = {}): FakeItem {
  return createFakeItem({ credential: 'value', id: 'id-1', title: 'token', ...options });
}

/** Returns a list of an item's objects, such as its fields or sections. */
function readList(item: FakeItem, key: 'fields' | 'sections'): Array<Record<string, unknown>> {
  const list: unknown = item[key];

  return Array.isArray(list) ? list.filter((entry): entry is Record<string, unknown> => typeof entry === 'object') : [];
}

// endregion | Helpers
