/**
 * Returns the one-sided Clopper–Pearson upper bound on a miss rate, at the given confidence, after `misses` misses in
 * `positives` positive examples: the rate at which seeing no more than `misses` misses has probability
 * `1 - confidence`. `misses` is below `positives`, and `confidence` is between 0 and 1.
 */
export function missRateUpperBound(misses: number, positives: number, confidence: number): number {
  const tail = 1 - confidence;
  let low = 0;
  let high = 1;
  while (high - low > TOLERANCE) {
    const middle = (low + high) / 2;
    if (binomialCdf(misses, positives, middle) > tail) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

// region | Helpers

const TOLERANCE = 1e-9;

/** Returns the probability of no more than `k` successes in `n` trials of probability `p`. */
function binomialCdf(k: number, n: number, p: number): number {
  let term = (1 - p) ** n;
  let sum = term;
  for (let index = 1; index <= k; index += 1) {
    // Derive each term from the previous one, so that the binomial coefficient never overflows.
    term *= ((n - index + 1) / index) * (p / (1 - p));
    sum += term;
  }
  return sum;
}

// endregion | Helpers
