import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { LoadedStore } from '../../store/LoadedStore.ts';
import { openStores } from '../../store/openStores.ts';
import { IDS, renderManifest, renderRecord } from '../../test-utils/store-files.ts';
import { editRecord, type RecordEdits } from '../editRecord.ts';
import { createSnapshotContext } from '../write-context.ts';

const PERSON = `records/jane-doe--${IDS.a}.md`;

const EVENT = `records/meeting--${IDS.b}.md`;

const EVENT_CONTENT = [
  '---',
  `id: ${IDS.b}`,
  'record-type: event',
  'title: Meeting',
  'created-at: 2026-01-01',
  'date: 2026-01-01',
  'tags: [b, a]',
  'participants:',
  '  - entity: jane-doe # Resolved by memex store fix.',
  '    role: host',
  "  - entity: 'jane'",
  '---',
  '',
  'See [[jane--ULID]] and the notes.',
  '',
].join('\n');

const JANE = `jane-doe--${IDS.a}`;

describe(editRecord, () => {
  it('replaces only the edited values and body spans, keeping every other byte', async () => {
    using tree = createTempTree(storeFiles());

    const result = await edit(tree, {
      fields: [
        { pointer: '/participants/0/entity', value: JANE },
        { pointer: '/participants/1/entity', value: JANE },
      ],
      body: [{ start: 4, end: 18, text: `[[${JANE}|Jane Doe]]` }],
    });

    expect(result).toMatchObject({ ok: true, unapplied: [], written: true });
    expect(tree.read(EVENT)).toBe(
      EVENT_CONTENT.replace('entity: jane-doe #', () => `entity: ${JANE} #`)
        .replace("entity: 'jane'", () => `entity: '${JANE}'`)
        .replace('[[jane--ULID]]', () => `[[${JANE}|Jane Doe]]`),
    );
  });

  it('reports an edit whose pointer does not reach a scalar, and makes the others', async () => {
    using tree = createTempTree(storeFiles());

    const result = await edit(tree, {
      fields: [
        { pointer: '/participants', value: JANE },
        { pointer: '/participants/0/entity', value: JANE },
      ],
      body: [],
    });

    expect(result).toMatchObject({ ok: true, unapplied: [{ pointer: '/participants' }], written: true });
    expect(tree.read(EVENT)).toContain(`entity: ${JANE} #`);
  });

  it('checks the edit without writing it on a dry run', async () => {
    using tree = createTempTree(storeFiles());

    const result = await edit(tree, {
      fields: [{ pointer: '/participants/0/entity', value: JANE }],
      body: [],
      dryRun: true,
    });

    expect(result).toMatchObject({ ok: true, written: false });
    expect(tree.read(EVENT)).toBe(EVENT_CONTENT);
  });

  it('refuses an edit that adds an error, and writes nothing', async () => {
    using tree = createTempTree(storeFiles());

    const result = await edit(tree, { fields: [{ pointer: '/date', value: 'soon' }], body: [] });

    expect(result).toMatchObject({ ok: false, findings: [{ code: 'schema', severity: 'error' }] });
    expect(tree.read(EVENT)).toBe(EVENT_CONTENT);
  });

  it('refuses with a conflict when the file changed after the store was read, and writes nothing', async () => {
    using tree = createTempTree(storeFiles());
    const changed = EVENT_CONTENT.replace('See ', 'Saw ');

    const result = await edit(tree, { fields: [{ pointer: '/participants/0/entity', value: JANE }], body: [] }, () => {
      tree.write(EVENT, changed);
    });

    expect(result).toMatchObject({ ok: false, findings: [{ code: 'conflict', severity: 'error', path: EVENT }] });
    expect(tree.read(EVENT)).toBe(changed);
  });

  it('writes a record whose errors the edit does not add to', async () => {
    using tree = createTempTree(storeFiles());

    // The second participant's bare slug stays unresolved, and the record already reports it.
    const result = await edit(tree, { fields: [{ pointer: '/participants/0/entity', value: JANE }], body: [] });

    expect(result).toMatchObject({ ok: true, written: true });
  });
});

// region | Helpers

async function edit(tree: TempTree, edits: RecordEdits, afterOpen?: () => void): ReturnType<typeof editRecord> {
  const set = await openStores([tree.dir]);
  const [store] = set.loaded;
  if (!(store instanceof LoadedStore)) throw new TypeError('The store did not open.');
  const entry = store.entries.find((candidate) => candidate.record.path === EVENT);
  if (entry === undefined) throw new Error('The event did not load.');
  afterOpen?.();
  return editRecord(createSnapshotContext(store, set.loaded), entry, edits);
}

function storeFiles(): Record<string, string> {
  return {
    'store.yaml': renderManifest(),
    [PERSON]: renderRecord({ id: IDS.a, 'record-type': 'entity', kind: 'person', title: 'Jane Doe' }),
    [EVENT]: EVENT_CONTENT,
  };
}

// endregion | Helpers
