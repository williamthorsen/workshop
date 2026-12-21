import { describe, expect, it } from 'vitest';

import { DEFAULT_MODEL_ID, MODEL_IDS, MODELS } from '../models.ts';

describe('MODELS', () => {
  it('contains the default model, and each id once', () => {
    expect(MODEL_IDS).toContain(DEFAULT_MODEL_ID);
    expect(new Set(MODEL_IDS).size).toBe(MODEL_IDS.length);
  });

  it.each(MODELS)('declares an edit pipeline for $id exactly when it takes references', (model) => {
    expect(model.pipelines.edit !== undefined).toBe(model.maxReferences > 0);
  });

  it.each(MODELS)('names each pipeline of $id as module:Class', (model) => {
    for (const pipeline of Object.values(model.pipelines)) {
      expect(pipeline).toMatch(/^mflux(\.\w+)+:[A-Z]\w*$/);
    }
  });
});
