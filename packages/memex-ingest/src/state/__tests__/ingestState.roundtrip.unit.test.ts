import fs from 'node:fs';
import path from 'node:path';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import type { IngestState } from '../../model/types.ts';
import { IngestStateError, readIngestState, STATE_PATH } from '../readIngestState.ts';
import { serializeIngestState, writeIngestState } from '../writeIngestState.ts';

const STATE: IngestState = {
  mail: {
    cursor: 'h42',
    watermark: { time: '2026-12-02T10:00:00Z', items: [{ id: 'm9', time: '2026-12-02T10:00:00Z' }] },
    readAt: '2026-12-02T11:00:00.000Z',
  },
  chat: { cursor: null, watermark: { time: '2026-12-01T00:00:00Z', items: [] }, readAt: '2026-12-02T11:00:00.000Z' },
};

describe('ingestion state', () => {
  it('reads back every field that it writes', async () => {
    using tree = createTempTree({ 'store.yaml': '' });

    await writeIngestState(tree.dir, STATE, 4242);

    await expect(readIngestState(tree.dir)).resolves.toStrictEqual(STATE);
    expect(tree.list('ingest')).toStrictEqual(['state.json']);
  });

  it('writes source ids in code-point order with the file spellings of the keys', () => {
    const text = serializeIngestState(STATE);

    expect(text.indexOf('"chat"')).toBeLessThan(text.indexOf('"mail"'));
    expect(text).toContain('"read-at": "2026-12-02T11:00:00.000Z"');
    expect(text.startsWith('{\n  "version": 1,')).toBe(true);
    expect(text.endsWith('}\n')).toBe(true);
  });

  it('reads a store without a state file as an empty state', async () => {
    using tree = createTempTree({ 'store.yaml': '' });

    await expect(readIngestState(tree.dir)).resolves.toStrictEqual({});
  });

  it('keeps the previous state when a write stopped before its rename', async () => {
    using tree = createTempTree({ [STATE_PATH]: serializeIngestState(STATE), [`${STATE_PATH}.99.tmp`]: '{"vers' });

    await expect(readIngestState(tree.dir)).resolves.toStrictEqual(STATE);
  });

  it.each([
    ['text that is not JSON', '{'],
    ['an unknown version', JSON.stringify({ version: 2, sources: {} })],
    [
      'an entry without a watermark',
      JSON.stringify({ version: 1, sources: { mail: { cursor: null, 'read-at': 'x' } } }),
    ],
  ])('rejects %s', async (_label, text) => {
    using tree = createTempTree({ [STATE_PATH]: text });

    await expect(readIngestState(tree.dir)).rejects.toThrow(IngestStateError);
    await expect(readIngestState(tree.dir)).rejects.toThrow(path.join(tree.dir, STATE_PATH));
  });

  it('replaces an existing state file', async () => {
    using tree = createTempTree({ [STATE_PATH]: serializeIngestState(STATE) });

    await writeIngestState(tree.dir, {}, 1);

    expect(JSON.parse(fs.readFileSync(path.join(tree.dir, STATE_PATH), 'utf8'))).toStrictEqual({
      version: 1,
      sources: {},
    });
  });
});
