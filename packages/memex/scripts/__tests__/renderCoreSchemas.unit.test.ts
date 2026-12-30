import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { GENERATED_SCHEMAS_PATH, renderCoreSchemas } from '../renderCoreSchemas.ts';

describe(renderCoreSchemas, () => {
  it('renders the committed core schemas, so the committed file is current with the schemas', async () => {
    const committed = readFileSync(path.join(import.meta.dirname, '..', '..', GENERATED_SCHEMAS_PATH), 'utf8');

    await expect(renderCoreSchemas()).resolves.toBe(committed);
  });
});
