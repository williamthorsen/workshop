import { describe, expect, it } from 'vitest';

import { type CoreRecordType, getCoreSchemaId } from '../coreSchemas.ts';
import { createSchemaValidator } from '../createSchemaValidator.ts';

const ajv = createSchemaValidator();
const validateDeadline = compileRecordValidator('deadline');
const validateDocument = compileRecordValidator('document');
const validateEntity = compileRecordValidator('entity');
const validateEvent = compileRecordValidator('event');
const validateStore = ajv.compile({ $ref: getCoreSchemaId('store') });

const designExample = {
  id: '01JF8Z9K2P4R6S8T0V2X4Z6B8D',
  'record-type': 'event',
  kind: 'annual-filing',
  title: 'Annual report filed for 2026',
  'created-at': '2026-12-28T15:04:06Z',
  date: '2026-03-14',
  participants: [
    { entity: 'example-co--01JF8ZA3H5K7M9P1R3T5V7X9Z1', role: 'filer' },
    { entity: 'jane-doe--01JF8Z6Q4M9W1T3Y5B7C2D0E8G' },
  ],
  sources: ['filing-receipt--01JF8ZB7N9Q1S3V5W7Y9A1C3E5'],
  'external-refs': [{ system: 'registry', ref: 'AR-2026-004417' }],
};

const deadlineRecord = {
  id: '01JF8ZC1D3F5H7K9M1P3R5T7V9',
  'record-type': 'deadline',
  kind: 'annual-filing',
  title: 'Annual report for 2026 due',
  'created-at': '2026-12-28T15:04:06Z',
  due: '2027-03-31',
  status: 'open',
  participants: [{ entity: 'example-co--01JF8ZA3H5K7M9P1R3T5V7X9Z1', role: 'obligor' }],
  sources: ['companies-act--01JF8ZD2E4G6J8K0N2Q4S6T8W0'],
};

const validManifest = {
  'spec-version': 1,
  id: 'example-records',
  title: 'Example Co. records',
  scope: "The company's parties, events, and documents.",
  visibility: 'private',
  sidecars: ['accounts/*/todo.md'],
  'record-types': {
    entity: { kinds: { person: { schema: 'schemas/person.schema.json', directory: 'people' } } },
    event: { schema: 'schemas/event.overlay.schema.json' },
    document: {},
    observation: { schema: 'schemas/observation.schema.json', 'has-slug': false },
  },
};

describe('the common and event schemas', () => {
  it('accept the example record of the design', () => {
    expect(validateEvent(designExample)).toBe(true);
  });

  it.each(['id', 'record-type', 'title', 'created-at', 'kind', 'date'])('reject a record without %s', (field) => {
    expect(validateEvent(omit(designExample, field))).toBe(false);
  });

  it.each([
    ['created-at', '2026-12-28T15:04:06+01:00'],
    ['created-at', '28/12/2026'],
    ['id', '01jf8z9k2p4r6s8t0v2x4z6b8d'],
    ['supersedes', 'jane-doe'],
    ['supersedes', 'Jane--01JF8Z6Q4M9W1T3Y5B7C2D0E8G'],
    ['sources', [{}]],
    ['sources', ['not a reference']],
    ['external-refs', [{ system: 'registry' }]],
    ['participants', [{ role: 'filer' }]],
  ])('reject %s set to %j', (field, value) => {
    expect(validateEvent({ ...designExample, [field]: value })).toBe(false);
  });

  it('accepts a calendar date as created-at, an external source, and a bare-ULID reference', () => {
    const record = {
      ...designExample,
      'created-at': '2026-12-28',
      supersedes: '01JF8Z6Q4M9W1T3Y5B7C2D0E8G',
      sources: [{ kind: 'web-page', url: 'https://example.com/filing' }],
    };

    expect(validateEvent(record)).toBe(true);
  });

  it('allow fields that the core schemas do not declare', () => {
    expect(validateEvent({ ...designExample, 'updated-at': '2026-12-28' })).toBe(true);
  });
});

describe('the deadline schema', () => {
  const metBy = ['annual-filing--01JF8Z9K2P4R6S8T0V2X4Z6B8D'];

  it('accepts an open deadline', () => {
    expect(validateDeadline(deadlineRecord)).toBe(true);
  });

  it.each(['kind', 'due', 'status'])('rejects a deadline without %s', (field) => {
    expect(validateDeadline(omit(deadlineRecord, field))).toBe(false);
  });

  it.each([
    ['status', 'overdue'],
    ['met-by', ['not a reference']],
    ['participants', [{ role: 'obligor' }]],
  ])('rejects %s set to %j', (field, value) => {
    expect(validateDeadline({ ...deadlineRecord, [field]: value })).toBe(false);
  });

  it('accepts a met deadline with the records that met it', () => {
    expect(validateDeadline({ ...deadlineRecord, status: 'met', 'met-by': metBy })).toBe(true);
  });

  it.each([
    ['without met-by', {}],
    ['with an empty met-by', { 'met-by': [] }],
  ])('rejects a met deadline %s', (_label, fields) => {
    expect(validateDeadline({ ...deadlineRecord, status: 'met', ...fields })).toBe(false);
  });

  it.each(['open', 'missed', 'waived'])('accepts met-by on a %s deadline', (status) => {
    expect(validateDeadline({ ...deadlineRecord, status, 'met-by': metBy })).toBe(true);
  });
});

describe('the date fields of the core types', () => {
  const documentRecord = {
    id: '01JF8ZB7N9Q1S3V5W7Y9A1C3E5',
    'record-type': 'document',
    kind: 'email',
    title: 'Email confirming the filing',
    'created-at': '2026-12-28T15:04:06Z',
  };
  const entityRecord = {
    id: '01JF8Z6Q4M9W1T3Y5B7C2D0E8G',
    'record-type': 'entity',
    kind: 'person',
    title: 'Jane Doe',
    'created-at': '2026-12-28T15:04:06Z',
  };

  const validWhens = ['2026-03-14T15:04:06Z', '2026-03-14T15:04:06.250Z', '2026-03-14', '2026-03', '2026'];
  const invalidWhens = ['2026-03-14T15:04:06+13:00', '2026-03-14T15:04', '2026-13', '2026-3', '26', 'today'];

  it.each(validWhens)('accept %s as each date field', (when) => {
    expect(validateEvent({ ...designExample, date: when, end: when })).toBe(true);
    expect(validateDeadline({ ...deadlineRecord, due: when })).toBe(true);
    expect(validateDocument({ ...documentRecord, date: when })).toBe(true);
    expect(validateEntity(withRelation(entityRecord, { from: when, to: when }))).toBe(true);
  });

  it.each(invalidWhens)('reject %s as each date field', (when) => {
    expect(validateEvent({ ...designExample, date: when })).toBe(false);
    expect(validateEvent({ ...designExample, end: when })).toBe(false);
    expect(validateDeadline({ ...deadlineRecord, due: when })).toBe(false);
    expect(validateDocument({ ...documentRecord, date: when })).toBe(false);
    expect(validateEntity(withRelation(entityRecord, { from: when }))).toBe(false);
    expect(validateEntity(withRelation(entityRecord, { to: when }))).toBe(false);
  });
});

describe('the store schema', () => {
  it('accepts the manifest of the design', () => {
    expect(validateStore(validManifest)).toBe(true);
  });

  it('accepts a deadline type without a schema', () => {
    const manifest = { ...validManifest, 'record-types': { ...validManifest['record-types'], deadline: {} } };

    expect(validateStore(manifest)).toBe(true);
  });

  it('rejects a key that the format does not define', () => {
    expect(validateStore({ ...validManifest, extra: true })).toBe(false);
  });

  it('rejects a store-local type without a schema', () => {
    const manifest = { ...validManifest, 'record-types': { observation: { 'has-slug': false } } };

    expect(validateStore(manifest)).toBe(false);
  });

  it('accepts verbatim on a type and on a kind', () => {
    const manifest = {
      ...validManifest,
      'record-types': { document: { verbatim: true, kinds: { source: { verbatim: false } } } },
    };

    expect(validateStore(manifest)).toBe(true);
  });

  it('rejects a verbatim that is not a boolean', () => {
    const manifest = { ...validManifest, 'record-types': { document: { kinds: { source: { verbatim: 'yes' } } } } };

    expect(validateStore(manifest)).toBe(false);
  });

  it('rejects slug, the former name of has-slug, on a type', () => {
    const manifest = { ...validManifest, 'record-types': { document: { slug: false } } };

    expect(validateStore(manifest)).toBe(false);
  });

  it('rejects has-slug on a kind', () => {
    const manifest = { ...validManifest, 'record-types': { document: { kinds: { source: { 'has-slug': false } } } } };

    expect(validateStore(manifest)).toBe(false);
  });

  it('rejects an unknown visibility', () => {
    expect(validateStore({ ...validManifest, visibility: 'internal' })).toBe(false);
  });
});

// region | Helpers

/** Compiles a validator of the common schema composed with a core type's schema. */
function compileRecordValidator(recordType: CoreRecordType) {
  return ajv.compile({ allOf: [{ $ref: getCoreSchemaId('common') }, { $ref: getCoreSchemaId(recordType) }] });
}

/** Returns a copy of the record without one field. */
function omit(record: Record<string, unknown>, field: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).filter(([key]) => key !== field));
}

/** Returns an entity record with one relation that has the given dates. */
function withRelation(record: Record<string, unknown>, dates: { from?: string; to?: string }): Record<string, unknown> {
  return {
    ...record,
    relations: [{ kind: 'employee-of', entity: 'example-co--01JF8ZA3H5K7M9P1R3T5V7X9Z1', ...dates }],
  };
}

// endregion | Helpers
