import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { checkModelFits, estimateModelPeakBytes } from '../check-model-fits.ts';

const MODEL = 'org/model';

const WEIGHTS = { 'model/weights.safetensors': 'x'.repeat(1000) };

describe(checkModelFits, () => {
  it('passes a model whose estimated peak equals the memory', () => {
    using tree = createTempTree(WEIGHTS);

    const outcome = checkModelFits({
      model: MODEL,
      modelDir: tree.resolve('model'),
      totalMemoryBytes: estimateModelPeakBytes(1000),
    });

    expect(outcome).toStrictEqual({ ok: true });
  });

  it('refuses a model whose estimated peak exceeds the memory, naming the estimate and the memory in GiB', () => {
    using tree = createTempTree(WEIGHTS);

    const outcome = checkModelFits({ model: MODEL, modelDir: tree.resolve('model'), totalMemoryBytes: 2 ** 30 });

    expect(outcome).toStrictEqual({
      ok: false,
      message: `org/model needs an estimated ${(estimateModelPeakBytes(1000) / 2 ** 30).toFixed(1)} GiB to load, more than this machine's 1.0 GiB of memory; choose a smaller voice.model`,
    });
  });

  it('refuses a model directory that cannot be measured', () => {
    using tree = createTempTree({});

    const outcome = checkModelFits({ model: MODEL, modelDir: tree.resolve('absent'), totalMemoryBytes: 2 ** 40 });

    expect(outcome).toStrictEqual({ ok: false, message: expect.stringContaining('cannot measure the size of') });
  });
});

describe(estimateModelPeakBytes, () => {
  it('adds a fixed overhead to the size of the model directory', () => {
    const overhead = estimateModelPeakBytes(0);

    expect(overhead).toBeGreaterThan(0);
    expect(estimateModelPeakBytes(70e9)).toBe(70e9 + overhead);
  });
});
