import { describeError } from '@williamthorsen/toolbelt.errors';

import { measureDirSize } from '../portable/measure-dir-size.ts';

/** The model to check and the memory of the machine that would load it. */
export interface ModelFitRequest {
  readonly model: string;
  readonly modelDir: string;
  readonly totalMemoryBytes: number;
}

/** The outcome of the check: the model fits, or why it does not. */
export type ModelFitOutcome = { ok: true } | { ok: false; message: string };

/**
 * The least memory that the voice-clone server holds beyond the model's weights. The README's "Memory check" section
 * lists the measured peaks, each of which lies at or above the model directory's size plus this overhead.
 */
const PEAK_OVERHEAD_BYTES = 2.9e9;

/**
 * Refuses a model whose estimated peak exceeds the machine's memory, naming the estimate and the memory. A model
 * directory that cannot be measured is refused too.
 */
export function checkModelFits({ model, modelDir, totalMemoryBytes }: ModelFitRequest): ModelFitOutcome {
  let modelBytes: number;
  try {
    modelBytes = measureDirSize(modelDir);
  } catch (error) {
    return { ok: false, message: `cannot measure the size of ${modelDir} (${describeError(error)})` };
  }
  const peakBytes = estimateModelPeakBytes(modelBytes);
  if (peakBytes <= totalMemoryBytes) return { ok: true };
  return {
    ok: false,
    message: `${model} needs an estimated ${formatGibibytes(peakBytes)} GiB to load, more than this machine's ${formatGibibytes(totalMemoryBytes)} GiB of memory; choose a smaller voice.model`,
  };
}

/** Returns the least peak memory that the voice-clone server reaches with a model directory of `modelBytes`. */
export function estimateModelPeakBytes(modelBytes: number): number {
  return modelBytes + PEAK_OVERHEAD_BYTES;
}

// region | Helpers

/** Formats a size in gibibytes, to one decimal place. */
function formatGibibytes(bytes: number): string {
  return (bytes / 2 ** 30).toFixed(1);
}

// endregion | Helpers
