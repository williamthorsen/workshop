import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { GENERATED_TYPES_PATH, renderCoreRecordTypes } from '../renderCoreRecordTypes.ts';

describe(renderCoreRecordTypes, () => {
  it('renders the committed core record types, so the committed file is current with the schemas', async () => {
    const committed = readFileSync(path.join(import.meta.dirname, '..', '..', GENERATED_TYPES_PATH), 'utf8');

    await expect(renderCoreRecordTypes()).resolves.toBe(committed);
  });

  it('keeps the kebab-case field names of the file', async () => {
    const rendered = await renderCoreRecordTypes();

    expect(rendered).toContain("'created-at': string;");
    expect(rendered).toContain("'external-refs'?:");
  });
});
