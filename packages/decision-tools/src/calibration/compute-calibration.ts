import { missRateUpperBound } from './miss-rate-bound.ts';

/** The confidence at which the report states the upper bound on the miss rate. */
export const CALIBRATION_CONFIDENCE = 0.95;

/** One labelled example's probability of yes. */
export interface ExampleScore {
  readonly id: string;
  /** True for an example on which the consumer must act. */
  readonly label: boolean;
  readonly probability: number;
}

/** The outcome of a threshold for one number of tolerated misses. */
export interface CalibrationRow {
  readonly misses: number;
  /** The highest threshold at which no more than `misses` positive examples score strictly below it. */
  readonly threshold: number;
  /** The examples of either class that score strictly below the threshold, which a consumer would skip. */
  readonly skippedCount: number;
  readonly skippedShare: number;
  readonly missRateUpperBound: number;
}

/** The report of a calibration, before the model, the endpoint, and the scores are added to it. */
export interface Calibration {
  readonly positives: number;
  readonly negatives: number;
  /** ROC AUC: the share of positive-negative pairs in which the positive scores higher, a tie counting half. */
  readonly auc: number;
  readonly confidence: number;
  /** The `--misses` asked for; the rows stop below the count of positives when this reaches it. */
  readonly requestedMisses: number;
  readonly rows: readonly CalibrationRow[];
}

/**
 * Computes the threshold for each number of tolerated misses from 0 to `maxMisses`, stopping at one below the count of
 * positives. The scores contain at least one positive and one negative example.
 */
export function computeCalibration(scores: readonly ExampleScore[], maxMisses: number): Calibration {
  const positiveScores = scores
    .filter((score) => score.label)
    .map((score) => score.probability)
    .toSorted((a, b) => a - b);
  const negativeScores = scores.filter((score) => !score.label).map((score) => score.probability);

  const lastRow = Math.min(maxMisses, positiveScores.length - 1);
  const rows: CalibrationRow[] = [];
  for (let misses = 0; misses <= lastRow; misses += 1) {
    const threshold = readAt(positiveScores, misses);
    const skippedCount = scores.filter((score) => score.probability < threshold).length;
    rows.push({
      misses,
      threshold,
      skippedCount,
      skippedShare: skippedCount / scores.length,
      missRateUpperBound: missRateUpperBound(misses, positiveScores.length, CALIBRATION_CONFIDENCE),
    });
  }

  return {
    positives: positiveScores.length,
    negatives: negativeScores.length,
    auc: computeAuc(positiveScores, negativeScores),
    confidence: CALIBRATION_CONFIDENCE,
    requestedMisses: maxMisses,
    rows,
  };
}

// region | Helpers

/** Returns the Mann–Whitney estimate of ROC AUC, counting a tie as half a win. */
function computeAuc(positiveScores: readonly number[], negativeScores: readonly number[]): number {
  let wins = 0;
  for (const positive of positiveScores) {
    for (const negative of negativeScores) {
      if (positive > negative) wins += 1;
      else if (positive === negative) wins += 0.5;
    }
  }
  return wins / (positiveScores.length * negativeScores.length);
}

/** Returns the element at `index`, which the caller keeps within the array. */
function readAt(values: readonly number[], index: number): number {
  const value = values[index];
  if (value === undefined) throw new Error(`Index ${index} is outside ${values.length} values.`);
  return value;
}

// endregion | Helpers
