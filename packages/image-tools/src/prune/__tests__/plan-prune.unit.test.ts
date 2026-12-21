import { describe, expect, it } from 'vitest';

import { buildRecordFixture } from '../../test-utils/build-record-fixture.ts';
import { planPrune, type RunEntry, type RunSnapshot } from '../plan-prune.ts';

const NOW = new Date('2026-12-21T12:00:00.000Z');
const DAY_MS = 86_400_000;
const OLD = '2026-12-01T12:00:00.000Z';

/** Every file of the fixture's run: its four images and its record. */
const ENTRIES: readonly RunEntry[] = [
  { isFile: true, name: 'engraving-1.png', size: 300 },
  { isFile: true, name: 'engraving-2.png', size: 400 },
  { isFile: true, name: 'oil-1.png', size: 100 },
  { isFile: true, name: 'oil-2.png', size: 200 },
  { isFile: true, name: 'run.json', size: 10 },
];

const KEPT_OIL_1 = JSON.stringify({
  kept: [{ file: 'oil-1.png', keptAt: OLD, spec: '/repo/hero.render.yaml', to: '/repo/hero.png' }],
});

describe(planPrune, () => {
  it('plans the deletion of every image of an old run without a kept image', () => {
    expect(planOne(buildSnapshot())).toStrictEqual({
      kind: 'images',
      runDir: '/runs/a',
      files: ['engraving-1.png', 'engraving-2.png', 'oil-1.png', 'oil-2.png'],
      bytes: 1000,
    });
  });

  it('never plans the deletion of a kept image', () => {
    expect(planOne(buildSnapshot({ keptText: KEPT_OIL_1 }))).toMatchObject({
      kind: 'images',
      files: ['engraving-1.png', 'engraving-2.png', 'oil-2.png'],
      bytes: 900,
    });
  });

  it('leaves a run that is not older than the threshold', () => {
    const createdAt = new Date(NOW.getTime() - DAY_MS).toISOString();

    expect(planOne(buildSnapshot({ createdAt }))).toStrictEqual({ kind: 'recent', runDir: '/runs/a' });
  });

  it('treats every run as old without a threshold', () => {
    const [plan] = planPrune({
      isWholeRuns: false,
      now: NOW,
      runs: [buildSnapshot({ createdAt: NOW.toISOString() })],
      thresholdMs: undefined,
    });

    expect(plan).toMatchObject({ kind: 'images', bytes: 1000 });
  });

  it('counts only the listed images that are present as regular files', () => {
    const entries: RunEntry[] = [
      { isFile: true, name: 'oil-1.png', size: 100 },
      { isFile: false, name: 'oil-2.png', size: 0 },
      { isFile: true, name: 'notes.png', size: 50 },
      { isFile: true, name: 'run.json', size: 10 },
    ];

    expect(planOne(buildSnapshot({ entries }))).toMatchObject({ kind: 'images', files: ['oil-1.png'], bytes: 100 });
  });

  it('plans an empty deletion for a run whose images are all kept or gone', () => {
    expect(planOne(buildSnapshot({ entries: [ENTRIES[2], ENTRIES[4]], keptText: KEPT_OIL_1 }))).toMatchObject({
      kind: 'images',
      files: [],
      bytes: 0,
    });
  });

  it('treats an empty kept.json as a run without a kept image', () => {
    const snapshot = buildSnapshot({ entries: [...ENTRIES, kept()], keptText: '{"kept":[]}' });

    expect(planOne(snapshot, { isWholeRuns: true })).toStrictEqual({
      kind: 'whole-run',
      runDir: '/runs/a',
      bytes: 1012,
    });
  });

  describe('under --whole-runs', () => {
    it('plans the deletion of a run that contains only files that thor-image writes', () => {
      const entries = [...ENTRIES, { isFile: true, name: 'review.html', size: 5 }];

      expect(planOne(buildSnapshot({ entries }), { isWholeRuns: true })).toStrictEqual({
        kind: 'whole-run',
        runDir: '/runs/a',
        bytes: 1015,
      });
    });

    it('prunes the images of a run that has a kept image', () => {
      const snapshot = buildSnapshot({ entries: [...ENTRIES, kept()], keptText: KEPT_OIL_1 });

      expect(planOne(snapshot, { isWholeRuns: true })).toMatchObject({
        kind: 'images',
        files: ['engraving-1.png', 'engraving-2.png', 'oil-2.png'],
        reason: 'has-kept',
      });
    });

    it.each([
      ['a file that thor-image did not write', { isFile: true, name: 'notes.txt', size: 1 }],
      ['a subdirectory', { isFile: false, name: 'extra', size: 0 }],
      ['a symlink named like an image', { isFile: false, name: 'oil-1.png', size: 0 }],
    ])('prunes the images of a run that contains %s', (_label, foreign) => {
      const entries = [...ENTRIES.filter((entry) => entry.name !== foreign.name), foreign];

      expect(planOne(buildSnapshot({ entries }), { isWholeRuns: true })).toMatchObject({
        kind: 'images',
        reason: 'foreign-files',
      });
    });
  });

  describe('a run that it cannot read', () => {
    it('skips a run whose record is invalid, naming each problem', () => {
      const recordText = JSON.stringify({ ...buildRecordFixture(), modelId: 3 });

      expect(planOne({ ...buildSnapshot(), recordText })).toStrictEqual({
        kind: 'skipped',
        runDir: '/runs/a',
        problems: ['run.json: modelId: must be a string'],
      });
    });

    it.each([['yesterday'], ['2026-12-01'], ['2026-12-01T12:00:00Z']])('skips a run created at %o', (createdAt) => {
      expect(planOne(buildSnapshot({ createdAt }))).toStrictEqual({
        kind: 'skipped',
        runDir: '/runs/a',
        problems: ['run.json: createdAt: must be an ISO 8601 instant'],
      });
    });

    it('skips an old run whose kept.json is invalid', () => {
      expect(planOne(buildSnapshot({ keptText: '{"kept": {}}' }))).toStrictEqual({
        kind: 'skipped',
        runDir: '/runs/a',
        problems: ['kept.json: kept: must be a list'],
      });
    });

    it('leaves a recent run whose kept.json is invalid, because it would not touch it', () => {
      const createdAt = NOW.toISOString();

      expect(planOne(buildSnapshot({ createdAt, keptText: '{' }))).toStrictEqual({ kind: 'recent', runDir: '/runs/a' });
    });
  });

  it('plans each run in order', () => {
    const recent = { ...buildSnapshot({ createdAt: NOW.toISOString() }), runDir: '/runs/b' };

    expect(
      planPrune({ isWholeRuns: false, now: NOW, runs: [buildSnapshot(), recent], thresholdMs: 7 * DAY_MS }).map(
        (plan) => plan.kind,
      ),
    ).toStrictEqual(['images', 'recent']);
  });
});

// region | Helpers

/** Returns a snapshot of the fixture's run, created on `OLD` with every file present and no `kept.json`. */
function buildSnapshot(
  overrides: { createdAt?: string; entries?: readonly (RunEntry | undefined)[]; keptText?: string } = {},
): RunSnapshot {
  return {
    entries: (overrides.entries ?? ENTRIES).filter((entry) => entry !== undefined),
    keptText: overrides.keptText,
    recordText: JSON.stringify(buildRecordFixture({ createdAt: overrides.createdAt ?? OLD })),
    runDir: '/runs/a',
  };
}

/** Returns the entry of a two-byte `kept.json`. */
function kept(): RunEntry {
  return { isFile: true, name: 'kept.json', size: 2 };
}

/** Plans one run against a seven-day threshold. */
function planOne(snapshot: RunSnapshot, options: { isWholeRuns?: boolean } = {}) {
  const [plan] = planPrune({
    isWholeRuns: options.isWholeRuns ?? false,
    now: NOW,
    runs: [snapshot],
    thresholdMs: 7 * DAY_MS,
  });
  return plan;
}

// endregion | Helpers
