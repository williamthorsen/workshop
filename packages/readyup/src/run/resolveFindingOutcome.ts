import { readSourceText } from '../check-utils/project/readTrackedSources.ts';
import type { SweepRecorder } from '../check-utils/project/sweepRecorder.ts';
import type { CheckOutcome, FindingOutcome, OutcomeFinding } from '../kits/types.ts';
import type { PragmaLedger } from './PragmaLedger.ts';
import { suppressesFinding } from './suppressesFinding.ts';

/**
 * Returns a check's verdict, reason, and fraction, after dropping the findings suppressed for it by a pragma.
 *
 * The denominator counts every surviving site, reported or not, so the checks of one run share a denominator
 * that the reader can compare across them, and a suppressed site leaves both halves of it. `adoptedCount` is
 * the numerator; when it is omitted, the outcome has no progress at all.
 *
 * When `ledger` is passed, the function records in it which sites the check's pragmas suppressed. The paths that
 * the check declared in `scanned` go to `recorder` when one is passed, and to `ledger` otherwise. A sweep read
 * through `readTrackedSources` reports itself. What is passed here is the reading that a check did some other way.
 * A caller passes neither when the run should keep no record of a check.
 */
export function resolveFindingOutcome(
  outcome: FindingOutcome,
  checkIds: readonly string[],
  { ledger, recorder = ledger }: { ledger?: PragmaLedger | undefined; recorder?: SweepRecorder | undefined } = {},
): CheckOutcome {
  if (outcome.scanned !== undefined) recorder?.recordScanned(outcome.scanned);

  const surviving = excludeSuppressed(outcome.findings, checkIds, ledger);
  const reported = surviving.filter((finding) => finding.reported);

  const { adoptedCount } = outcome;
  const progress =
    adoptedCount === undefined
      ? undefined
      : ({ count: adoptedCount + surviving.length, passedCount: adoptedCount, type: 'fraction' } as const);

  if (reported.length === 0) return { ok: true, progress };
  return { detail: reported.map((finding) => describeFinding(finding)).join(', '), ok: false, progress };
}

// region | Helpers

/** Names one finding by where it is, and by the symbol that it declares if it declares one. */
function describeFinding(finding: OutcomeFinding): string {
  const location = `${finding.path}:${finding.line}`;
  return finding.symbol === undefined ? location : `${finding.symbol} (${location})`;
}

/**
 * Drops the findings that a source suppressed with an `rdy-ignore` pragma naming this check or naming no check.
 *
 * Each path is split into lines once, so a file with ten findings is read once and split once between
 * them. A path with no readable text suppresses nothing.
 */
function excludeSuppressed(
  findings: readonly OutcomeFinding[],
  checkIds: readonly string[],
  ledger: PragmaLedger | undefined,
): readonly OutcomeFinding[] {
  const linesByPath = new Map<string, readonly string[] | undefined>();
  return findings.filter((finding) => {
    if (!linesByPath.has(finding.path)) {
      linesByPath.set(finding.path, readSourceText(finding.path)?.split('\n'));
    }

    const lines = linesByPath.get(finding.path);
    const isSuppressed = lines !== undefined && suppressesFinding(lines, finding.line, checkIds);
    if (isSuppressed) ledger?.recordSuppressed(finding.path, finding.line);
    return !isSuppressed;
  });
}

// endregion | Helpers
