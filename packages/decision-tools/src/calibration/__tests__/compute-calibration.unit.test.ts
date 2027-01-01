import { describe, expect, it } from 'vitest';

import { computeCalibration, type ExampleScore } from '../compute-calibration.ts';
import { missRateUpperBound } from '../miss-rate-bound.ts';

describe(computeCalibration, () => {
  it('sets each row threshold at the positive score above the tolerated misses', () => {
    const scores = [
      positive('p1', 0.3),
      positive('p2', 0.1),
      positive('p3', 0.6),
      negative('n1', 0.01),
      negative('n2', 0.2),
      negative('n3', 0.05),
    ];

    const calibration = computeCalibration(scores, 1);

    expect(calibration).toMatchObject({ positives: 3, negatives: 3, requestedMisses: 1, confidence: 0.95 });
    expect(calibration.rows).toStrictEqual([
      {
        misses: 0,
        threshold: 0.1,
        skippedCount: 2,
        skippedShare: 2 / 6,
        missRateUpperBound: missRateUpperBound(0, 3, 0.95),
      },
      {
        misses: 1,
        threshold: 0.3,
        skippedCount: 4,
        skippedShare: 4 / 6,
        missRateUpperBound: missRateUpperBound(1, 3, 0.95),
      },
    ]);
  });

  it('does not count an example that scores exactly at the threshold as skipped', () => {
    const scores = [positive('p1', 0.2), negative('n1', 0.2), negative('n2', 0.1)];

    const [row] = computeCalibration(scores, 0).rows;

    expect(row).toMatchObject({ threshold: 0.2, skippedCount: 1 });
  });

  it('stops the rows one below the count of positives', () => {
    const scores = [positive('p1', 0.2), positive('p2', 0.4), negative('n1', 0.1)];

    const calibration = computeCalibration(scores, 5);

    expect(calibration.rows.map((row) => row.misses)).toStrictEqual([0, 1]);
    expect(calibration.requestedMisses).toBe(5);
  });

  it('reports an AUC of 1 for perfect separation', () => {
    const scores = [positive('p1', 0.9), positive('p2', 0.8), negative('n1', 0.1), negative('n2', 0.2)];

    expect(computeCalibration(scores, 0).auc).toBe(1);
  });

  it('reports an AUC of 0.5 when every score is the same', () => {
    const scores = [positive('p1', 0.5), positive('p2', 0.5), negative('n1', 0.5)];

    expect(computeCalibration(scores, 0).auc).toBe(0.5);
  });
});

// region | Helpers

/** Returns the score of a negative example. */
function negative(id: string, probability: number): ExampleScore {
  return { id, label: false, probability };
}

/** Returns the score of a positive example. */
function positive(id: string, probability: number): ExampleScore {
  return { id, label: true, probability };
}

// endregion | Helpers
