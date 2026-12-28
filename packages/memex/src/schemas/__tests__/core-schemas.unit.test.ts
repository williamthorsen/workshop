import { describe, expect, it } from 'vitest';

import { getCoreSchemaId } from '../coreSchemas.ts';
import { createSchemaValidator } from '../createSchemaValidator.ts';

const ajv = createSchemaValidator();
const validateEvent = ajv.compile({ allOf: [{ $ref: getCoreSchemaId('common') }, { $ref: getCoreSchemaId('event') }] });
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
    observation: { schema: 'schemas/observation.schema.json', slug: false },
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
    ['date', '2026-03-14T00:00:00Z'],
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

describe('the store schema', () => {
  it('accepts the manifest of the design', () => {
    expect(validateStore(validManifest)).toBe(true);
  });

  it('rejects a key that the format does not define', () => {
    expect(validateStore({ ...validManifest, extra: true })).toBe(false);
  });

  it('rejects a store-local type without a schema', () => {
    const manifest = { ...validManifest, 'record-types': { observation: { slug: false } } };

    expect(validateStore(manifest)).toBe(false);
  });

  it('rejects an unknown visibility', () => {
    expect(validateStore({ ...validManifest, visibility: 'internal' })).toBe(false);
  });
});

// region | Helpers

function omit(record: Record<string, unknown>, field: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).filter(([key]) => key !== field));
}

// endregion | Helpers
