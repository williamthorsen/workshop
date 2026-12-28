import { stringify } from 'yaml';

/** The ULIDs that the validation tests give their records, in sort order. */
export const IDS = {
  a: '01JH0000000000000000000001',
  b: '01JH0000000000000000000002',
  c: '01JH0000000000000000000003',
  d: '01JH0000000000000000000004',
} as const;

/** Renders a `store.yaml` with valid defaults that the given members replace. */
export function renderManifest(overrides: Record<string, unknown> = {}): string {
  return stringify({
    'spec-version': 1,
    id: 'test-store',
    title: 'Test store',
    scope: 'Records for a test.',
    visibility: 'private',
    'record-types': { entity: {}, event: {}, document: {}, assertion: {} },
    ...overrides,
  });
}

/** Renders a record file with the common fields of an assertion, which the given fields replace or extend. */
export function renderRecord(fields: Record<string, unknown>, body = ''): string {
  const frontmatter = stringify({
    'record-type': 'assertion',
    title: 'A record',
    'created-at': '2026-01-01',
    ...fields,
  });
  return `---\n${frontmatter}---\n${body === '' ? '' : `\n${body}\n`}`;
}
