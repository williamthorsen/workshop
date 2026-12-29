import { describe, expect, it } from 'vitest';

import { type CoreRecordType, getCoreSchemaId } from '../coreSchemas.ts';
import { createSchemaValidator } from '../createSchemaValidator.ts';

const ajv = createSchemaValidator();
const validateDocument = compileRecordValidator('document');
const validateEntity = compileRecordValidator('entity');
const validateEvent = compileRecordValidator('event');
const validateTask = compileRecordValidator('task');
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

const taskRecord = {
  id: '01JF8ZC1D3F5H7K9M1P3R5T7V9',
  'record-type': 'task',
  kind: 'annual-filing',
  title: 'File the annual report for 2026',
  'created-at': '2026-12-28T15:04:06Z',
  status: 'open',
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

describe('the task schema', () => {
  const closedBy = ['annual-filing--01JF8Z9K2P4R6S8T0V2X4Z6B8D'];
  const fullTask = {
    ...taskRecord,
    'due-at': '2027-03-31',
    participants: [{ entity: 'example-co--01JF8ZA3H5K7M9P1R3T5V7X9Z1', role: 'owner' }],
    sources: ['companies-act--01JF8ZD2E4G6J8K0N2Q4S6T8W0'],
  };

  it('accepts an open task with only kind and status among its own fields', () => {
    expect(validateTask(taskRecord)).toBe(true);
  });

  it('accepts an open task with a due date and participants', () => {
    expect(validateTask(fullTask)).toBe(true);
  });

  it.each(['kind', 'status'])('rejects a task without %s', (field) => {
    expect(validateTask(omit(taskRecord, field))).toBe(false);
  });

  it.each(['in-progress', 'waiting', 'paused'])('accepts an open task with progress %s', (progress) => {
    expect(validateTask({ ...taskRecord, progress })).toBe(true);
  });

  it('accepts a done task with closed-by and closed-at', () => {
    expect(validateTask({ ...fullTask, status: 'done', 'closed-at': '2027-03-14', 'closed-by': closedBy })).toBe(true);
  });

  it.each([
    ['without closed-by or closed-at', {}],
    ['with closed-by and closed-at', { 'closed-at': '2027-03-14T15:04:06Z', 'closed-by': closedBy }],
  ])('accepts a cancelled task %s', (_label, fields) => {
    expect(validateTask({ ...taskRecord, status: 'cancelled', ...fields })).toBe(true);
  });

  it.each([
    ['without closed-by', {}],
    ['with an empty closed-by', { 'closed-by': [] }],
  ])('rejects a done task %s', (_label, fields) => {
    expect(validateTask({ ...taskRecord, status: 'done', ...fields })).toBe(false);
  });

  it.each(['done', 'cancelled'])('rejects progress on a %s task', (status) => {
    expect(validateTask({ ...taskRecord, status, progress: 'paused', 'closed-by': closedBy })).toBe(false);
  });

  it.each([
    ['closed-at', '2027-03-14'],
    ['closed-by', closedBy],
  ])('rejects %s on an open task', (field, value) => {
    expect(validateTask({ ...taskRecord, [field]: value })).toBe(false);
  });

  it.each([
    ['status', 'missed'],
    ['progress', 'blocked'],
    ['closed-at', '2027-03'],
    ['closed-by', ['not a reference']],
    ['participants', [{ role: 'owner' }]],
  ])('rejects %s set to %j', (field, value) => {
    const status = field.startsWith('closed-') ? 'cancelled' : 'open';
    expect(validateTask({ ...taskRecord, status, [field]: value })).toBe(false);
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
    expect(validateTask({ ...taskRecord, 'due-at': when })).toBe(true);
    expect(validateDocument({ ...documentRecord, date: when })).toBe(true);
    expect(validateEntity(withRelation(entityRecord, { from: when, to: when }))).toBe(true);
  });

  it.each(invalidWhens)('reject %s as each date field', (when) => {
    expect(validateEvent({ ...designExample, date: when })).toBe(false);
    expect(validateEvent({ ...designExample, end: when })).toBe(false);
    expect(validateTask({ ...taskRecord, 'due-at': when })).toBe(false);
    expect(validateDocument({ ...documentRecord, date: when })).toBe(false);
    expect(validateEntity(withRelation(entityRecord, { from: when }))).toBe(false);
    expect(validateEntity(withRelation(entityRecord, { to: when }))).toBe(false);
  });
});

describe('the store schema', () => {
  it('accepts the manifest of the design', () => {
    expect(validateStore(validManifest)).toBe(true);
  });

  it('accepts a task type without a schema', () => {
    const manifest = { ...validManifest, 'record-types': { ...validManifest['record-types'], task: {} } };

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
