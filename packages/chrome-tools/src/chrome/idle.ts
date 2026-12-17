import fs from 'node:fs';

import { readActivitySignature } from './activity.ts';
import { type Invocation, refuse, requireCommand, runTolerantly, USAGE_CODE } from './invocation.ts';
import {
  composeQuitOutcome,
  listRunningProfiles,
  readQuitTimeout,
  type RunningProfile,
  terminateBrowser,
} from './quit.ts';
import type { OutcomeObserver, ProfileOutcome, QuitIdleResult } from './results.ts';

/** Where `quit --idle` records, across runs, since when each running browser has shown no activity. */
export const IDLE_RECORD_FILE = '.thor-chrome.idle';

/** Since when a browser process has shown no activity, and the activity signature that it showed then. */
interface IdleEntry {
  /** The digest from `readActivitySignature`, or `null` when it could not be read, which never matches. */
  activity: string | null;
  /** Epoch seconds. */
  idleSince: number;
  pid: string;
}

/** Whether a CDP client is connected to a browser: `unknown` when that cannot be read. */
type ClientState = 'connected' | 'idle' | 'unknown';

const UNIT_SECONDS: Record<string, number> = { d: 86_400, h: 3600, m: 60, s: 1 };

/**
 * Quits each running browser that has shown no activity for at least the duration, keeping its profile. Activity is a
 * connected CDP client, or a change to the activity signature between runs.
 *
 * Idle time counts from the last run that saw activity, which the idle record keeps between runs, so a run quits
 * nothing that an earlier run did not already see idle. A browser whose client state or signature cannot be read
 * counts as active.
 */
export async function quitIdleProfiles(
  invocation: Invocation,
  durationText: string,
  onOutcome: OutcomeObserver = () => {},
): Promise<QuitIdleResult> {
  const durationSeconds = parseDuration(invocation, durationText);
  const timeout = readQuitTimeout(invocation);
  requireCommand(invocation, 'curl');
  requireCommand(invocation, 'lsof');
  requireCommand(invocation, 'pgrep');

  const recordFile = `${invocation.profilesDir}/${IDLE_RECORD_FILE}`;
  const previous = readIdleRecord(recordFile);
  const next = new Map<string, IdleEntry>();
  const nowSeconds = Math.floor(invocation.deps.now() / 1000);
  const outcomes: ProfileOutcome[] = [];

  for (const profile of listRunningProfiles(invocation)) {
    if (readClientState(invocation, profile) !== 'idle') continue;

    const activity = readActivitySignature(invocation, profile) ?? null;
    const entry = previous.get(profile.name);
    const isUnchanged = entry?.pid === profile.pid && activity !== null && entry.activity === activity;
    const idleSince = isUnchanged ? entry.idleSince : nowSeconds;
    if (nowSeconds - idleSince < durationSeconds) {
      next.set(profile.name, { activity, idleSince, pid: profile.pid });
      continue;
    }
    const refusal = await terminateBrowser(invocation, profile.name, profile.pid, timeout, profile.proxyPid);
    if (refusal !== undefined) next.set(profile.name, { activity, idleSince, pid: profile.pid });
    const outcome = refusal ?? composeQuitOutcome(invocation, profile.name, profile.pid, true);
    outcomes.push(outcome);
    onOutcome(outcome);
  }

  if (fs.existsSync(invocation.profilesDir)) writeIdleRecord(recordFile, next);
  return { outcomes, type: 'quit-idle' };
}

/** Returns a duration of whole seconds, minutes, hours, or days, such as `2h`, in seconds, refusing any other form. */
export function parseDuration(invocation: Invocation, text: string): number {
  const [, count, unit] = /^([1-9]\d*)([dhms])$/.exec(text) ?? [];
  if (count === undefined || unit === undefined) {
    throw refuse(invocation, USAGE_CODE, `invalid duration '${text}' (a whole number and s, m, h, or d, as in 2h)`);
  }
  return Number(count) * (UNIT_SECONDS[unit] ?? 1);
}

// region | Helpers

/** Reports whether the value is an idle entry as the record stores it. */
function isIdleEntry(value: unknown): value is IdleEntry {
  return (
    typeof value === 'object' &&
    value !== null &&
    'activity' in value &&
    (typeof value.activity === 'string' || value.activity === null) &&
    'idleSince' in value &&
    typeof value.idleSince === 'number' &&
    'pid' in value &&
    typeof value.pid === 'string'
  );
}

/**
 * Reads whether a client holds an established connection on the advertised port, with the DevTools proxy when the
 * browser has one, since clients connect to it and its own connections to the browser use another port. Only `lsof`'s
 * clean nothing-found answer counts as idle: Any other answer proves nothing about the browser.
 */
function readClientState(invocation: Invocation, profile: RunningProfile): ClientState {
  if (profile.port === undefined) return 'unknown';
  const server = profile.proxyPid ?? profile.pid;
  const args = ['-nP', '-a', '-p', server, `-iTCP:${profile.port}`, '-sTCP:ESTABLISHED'];
  const result = runTolerantly(invocation, 'lsof', args);
  if (result.status === 0 && result.stdout.trim() !== '') return 'connected';
  if (result.status === 1 && result.stdout.trim() === '' && result.stderr.trim() === '') return 'idle';
  return 'unknown';
}

/** Returns the idle record's entries, or none when the record is absent or unreadable, which only delays a quit. */
function readIdleRecord(file: string): Map<string, IdleEntry> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return new Map();
  }
  if (typeof parsed !== 'object' || parsed === null) return new Map();
  return new Map(Object.entries(parsed).filter((entry): entry is [string, IdleEntry] => isIdleEntry(entry[1])));
}

/** Replaces the idle record through a rename, so that a concurrent run never reads a partial file. */
function writeIdleRecord(file: string, entries: Map<string, IdleEntry>): void {
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(Object.fromEntries(entries))}\n`);
  fs.renameSync(temporary, file);
}

// endregion | Helpers
