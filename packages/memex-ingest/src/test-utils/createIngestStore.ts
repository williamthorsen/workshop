import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { stringify } from 'yaml';

/** The `store.yaml` of a test store: people, payment and request tasks, email documents, and events. */
export const MANIFEST = stringify({
  'spec-version': 1,
  id: 'test-store',
  title: 'Test store',
  scope: 'Records for a test.',
  visibility: 'private',
  'record-types': {
    entity: { kinds: { person: { directory: 'people' } } },
    task: { kinds: { payment: {}, request: {} } },
    document: { kinds: { email: { directory: 'evidence' } } },
    event: {},
  },
});

/**
 * The config of a run that may create and update payment tasks, create requests, update people, and record its
 * evidence as email documents, with the open tasks that reference the sender in the context.
 */
export const WRITING_CONFIG = stringify({
  start: '2026-12-01T00:00:00Z',
  budget: 10,
  kinds: [
    { 'record-type': 'task', kind: 'payment', actions: ['create', 'update'], guidance: 'A bill to pay.' },
    { 'record-type': 'task', kind: 'request', actions: ['create'] },
    { 'record-type': 'entity', kind: 'person', actions: ['update'] },
  ],
  evidence: { kind: 'email' },
  context: { linked: [{ 'record-type': 'task', fields: { status: 'open' } }] },
});

/** Creates a temporary store with the test manifest, the config (by default `WRITING_CONFIG`), and further files. */
export function createIngestStore(
  options: { readonly config?: string; readonly files?: Record<string, string> } = {},
): TempTree {
  const { config = WRITING_CONFIG, files = {} } = options;
  return createTempTree({ 'store.yaml': MANIFEST, 'ingest/config.yaml': config, ...files });
}

/** Renders a record file with the given frontmatter and body. */
export function renderRecordFile(fields: Record<string, unknown>, body = ''): string {
  return `---\n${stringify(fields)}---\n${body === '' ? '' : `\n${body}\n`}`;
}
