import type { IssueReport } from './issueSecret.ts';
import { formatSecretArguments } from './renderRotateResult.ts';
import { PROGRAM_NAME } from './reportFailures.ts';

/** Renders a first issue as one JSON document, with `null` for each field that the issue did not reach. */
export function renderIssueJson(report: IssueReport): string {
  const document = {
    secret: report.secret,
    dryRun: report.dryRun,
    issuer: report.issuer,
    newValue: report.newValue,
    stored: report.stored,
    proof: report.proof,
    pendingRevocation: report.pendingRevocation,
    failure: report.failure,
  };

  return `${JSON.stringify(document, undefined, 2)}\n`;
}

/**
 * Renders a first issue as one line per step that it reached, then its closing lines: the step at which it stopped,
 * or the commands that push the value and revoke the values that it replaces.
 */
export function renderIssueText(report: IssueReport): string {
  const { issuer, newValue, proof, secret, stored } = report;
  const lines: string[] = [];

  if (newValue !== null) {
    const expiry = newValue.expiresOn === null ? '' : `, expiring ${newValue.expiresOn}`;
    lines.push(`created ${newValue.id} through ${issuer}${expiry}`);
  }
  if (stored) lines.push(`stored ${secret}`);
  if (proof === 'proved' && newValue !== null) lines.push(`proved ${newValue.id}`);
  lines.push(...describeClosing(report));

  return `${lines.join('\n')}\n`;
}

// region | Helpers

/** Describes how the issue ended. */
function describeClosing({ dryRun, failure, issuer, pendingRevocation, secret }: IssueReport): string[] {
  if (failure !== null) return [`issue stopped at ${failure.step}: ${failure.reason}`];

  const pending = pendingRevocation.join(', ');
  if (dryRun) {
    const recording = pending === '' ? '' : `, recording ${pending} as pending revocation`;
    return [`would issue ${secret} through ${issuer}${recording}`];
  }

  const target = formatSecretArguments(secret);
  return [
    `add each consumer with ${PROGRAM_NAME} consumer add ${target} <address>, then push the value with ${PROGRAM_NAME} rotate ${target}`,
    ...pendingRevocation.map(
      (entry) =>
        `${entry} is ready to revoke once nothing uses it; revoke it with ${PROGRAM_NAME} revoke ${target} --confirm ${entry}`,
    ),
  ];
}

// endregion | Helpers
