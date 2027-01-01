import type { JudgeRequest } from '../model/types.ts';
import type { TriageFailureOutcome, TriageSkipOutcome } from './outcomes.ts';
import type { TriageOptions } from './runIngest.ts';

/**
 * Asks the run's triage about a group and records a skip or a failure; returns whether the group is skipped, which is
 * when its score is below the threshold. A run without a triage skips nothing.
 */
export async function triageGroup(
  triage: TriageOptions | undefined,
  request: JudgeRequest,
  outcomes: { readonly skips: TriageSkipOutcome[]; readonly failures: TriageFailureOutcome[] },
): Promise<boolean> {
  if (triage === undefined) return false;
  const { group } = request;
  const where = { source: group.source, group: group.id, items: group.items.map((item) => item.id) };
  const verdict = await triage.triage.triage(request);
  if (!verdict.ok) {
    outcomes.failures.push({ ...where, kind: verdict.kind, message: verdict.message });
    return false;
  }
  if (verdict.score >= triage.threshold) return false;
  outcomes.skips.push({ ...where, score: verdict.score });
  return true;
}
