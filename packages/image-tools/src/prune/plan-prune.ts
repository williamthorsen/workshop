import { parseKeptRecord } from '../keep/update-kept-record.ts';
import { parseRunRecord } from '../record/parse-run-record.ts';

/** A plan that deletes a run's unkept images and keeps the run. */
export type ImagePlan = Extract<RunPlan, { readonly kind: 'images' }>;

/**
 * Decides, for each run, whether prune skips it, leaves it as recent, deletes its unkept images, or deletes it whole.
 * A run is old when more than `thresholdMs` separates its record's `createdAt` from `now`; without `thresholdMs`, every
 * run is old.
 */
export function planPrune(input: {
  readonly isWholeRuns: boolean;
  readonly now: Date;
  readonly runs: readonly RunSnapshot[];
  readonly thresholdMs: number | undefined;
}): RunPlan[] {
  const { isWholeRuns, now, runs, thresholdMs } = input;
  return runs.map((run) => planRun(run, now, thresholdMs, isWholeRuns));
}

/** One entry of a run directory, as the command lists it without following symlinks. */
export interface RunEntry {
  readonly isFile: boolean;
  readonly name: string;
  readonly size: number;
}

/** What prune does to one run directory. */
export type RunPlan =
  | { readonly kind: 'skipped'; readonly runDir: string; readonly problems: readonly string[] }
  | { readonly kind: 'recent'; readonly runDir: string }
  | {
      readonly kind: 'images';
      readonly runDir: string;
      readonly files: readonly string[];
      readonly bytes: number;
      /** Why `--whole-runs` pruned the images rather than deleting the run. */
      readonly reason?: 'foreign-files' | 'has-kept';
    }
  | { readonly kind: 'whole-run'; readonly runDir: string; readonly bytes: number };

/** One run directory as the command read it: the texts of its records and its entries. */
export interface RunSnapshot {
  readonly entries: readonly RunEntry[];
  /** The text of `kept.json`, or `undefined` when the run has none. */
  readonly keptText: string | undefined;
  readonly recordText: string;
  readonly runDir: string;
}

// region | Helpers

/** The files that thor-image writes into a run directory besides its images. */
const RUN_FILES: ReadonlySet<string> = new Set(['kept.json', 'review.html', 'run.json']);

/** Reports whether `text` is an instant in the ISO 8601 form that `Date.prototype.toISOString` writes. */
function isIsoInstant(text: string): boolean {
  const date = new Date(text);
  return !Number.isNaN(date.getTime()) && date.toISOString() === text;
}

/** Reports whether thor-image wrote the entry: a regular file that is one of the run's images or records. */
function isOwnFile(entry: RunEntry, imageFiles: ReadonlySet<string>): boolean {
  return entry.isFile && (imageFiles.has(entry.name) || RUN_FILES.has(entry.name));
}

/** Plans one run. */
function planRun(run: RunSnapshot, now: Date, thresholdMs: number | undefined, isWholeRuns: boolean): RunPlan {
  const { entries, runDir } = run;
  const parsed = parseRunRecord(run.recordText);
  if (!parsed.ok)
    return { kind: 'skipped', runDir, problems: parsed.problems.map((problem) => `run.json: ${problem}`) };
  const { record } = parsed;
  if (!isIsoInstant(record.createdAt)) {
    return { kind: 'skipped', runDir, problems: ['run.json: createdAt: must be an ISO 8601 instant'] };
  }
  if (thresholdMs !== undefined && now.getTime() - new Date(record.createdAt).getTime() <= thresholdMs) {
    return { kind: 'recent', runDir };
  }

  let keptFiles = new Set<string>();
  if (run.keptText !== undefined) {
    const parsedKept = parseKeptRecord(run.keptText);
    if (!parsedKept.ok) {
      return { kind: 'skipped', runDir, problems: parsedKept.problems.map((problem) => `kept.json: ${problem}`) };
    }
    keptFiles = new Set(parsedKept.kept.map((entry) => entry.file));
  }

  const imageFiles = new Set(record.images.map((image) => image.file));
  const unkept = entries.filter((entry) => entry.isFile && imageFiles.has(entry.name) && !keptFiles.has(entry.name));
  const imagePlan: ImagePlan = {
    kind: 'images',
    runDir,
    files: unkept.map((entry) => entry.name),
    bytes: sumSizes(unkept),
  };
  if (!isWholeRuns) return imagePlan;
  if (keptFiles.size > 0) return { ...imagePlan, reason: 'has-kept' };
  if (entries.some((entry) => !isOwnFile(entry, imageFiles))) return { ...imagePlan, reason: 'foreign-files' };
  return { kind: 'whole-run', runDir, bytes: sumSizes(entries) };
}

/** Sums the sizes of the entries in bytes. */
function sumSizes(entries: readonly RunEntry[]): number {
  return entries.reduce((total, entry) => total + entry.size, 0);
}

// endregion | Helpers
