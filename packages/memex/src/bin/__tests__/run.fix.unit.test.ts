import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { IDS, renderManifest, renderRecord } from '../../test-utils/store-files.ts';
import type { RunEffects } from '../run.ts';
import { type BufferedRun, runWithBuffers } from '../test-utils/runWithBuffers.ts';

const PERSON = `records/people/jane-doe--${IDS.a}.md`;

const EVENT = `records/events/meeting--${IDS.b}.md`;

const FACT = `records/facts/a-fact--${IDS.c}.md`;

const EVENT_CONTENT = [
  '---',
  `id: ${IDS.b}`,
  'record-type: event',
  'kind: meeting',
  'title: Meeting',
  'created-at: 2026-01-01',
  'date: 2026-01-01',
  '# Who was there.',
  'participants:',
  '  - entity: jane-doe',
  '    role: host',
  `  - entity: old-name--${IDS.a}`,
  'sources:',
  `  - ${IDS.c}`,
  '---',
  '',
  `Met [[old-name--${IDS.a}]] about [[a-fact--${IDS.c}|the fact]] and [[a-fact--${IDS.c}]].`,
  '',
].join('\n');

const FIXED_CONTENT = [
  '---',
  `id: ${IDS.b}`,
  'record-type: event',
  'kind: meeting',
  'title: Meeting',
  'created-at: 2026-01-01',
  'date: 2026-01-01',
  '# Who was there.',
  'participants:',
  `  - entity: jane-doe--${IDS.a}`,
  '    role: host',
  `  - entity: jane-doe--${IDS.a}`,
  'sources:',
  `  - a-fact--${IDS.c}`,
  '---',
  '',
  `Met [[jane-doe--${IDS.a}|Jane Doe]] about [[a-fact--${IDS.c}|the fact]] and [[a-fact--${IDS.c}|A fact]].`,
  '',
].join('\n');

const REPAIRS = [
  `${EVENT}: participants/0/entity: jane-doe -> jane-doe--${IDS.a}`,
  `${EVENT}: participants/1/entity: old-name--${IDS.a} -> jane-doe--${IDS.a}`,
  `${EVENT}: sources/0: ${IDS.c} -> a-fact--${IDS.c}`,
  `${EVENT}: line 1: [[old-name--${IDS.a}]] -> [[jane-doe--${IDS.a}|Jane Doe]]`,
  `${EVENT}: line 1: [[a-fact--${IDS.c}]] -> [[a-fact--${IDS.c}|A fact]]`,
].map((line) => `${line}\n`);

describe('memex store fix', () => {
  it('repairs every reference and link in place, and prints each repair', async () => {
    using tree = createTempTree(storeFiles());

    const { exitCode, stderr, stdout } = await fix(tree, []);

    expect({ exitCode, stderr }).toStrictEqual({
      exitCode: 0,
      stderr: 'memex store fix: made 5 repairs in 1 record\n',
    });
    expect(stdout.split(/(?<=\n)/)).toStrictEqual(REPAIRS);
    expect(tree.read(EVENT)).toBe(FIXED_CONTENT);
  });

  it('leaves a store that memex store check finds free of the findings that it covers', async () => {
    using tree = createTempTree(storeFiles());
    const before = await check(tree);

    await fix(tree, []);
    const after = await check(tree);

    expect(before.stdout).toMatch(/unresolved-slug/);
    expect(before.stdout).toMatch(/stale-reference-label/);
    expect(after).toStrictEqual({ exitCode: 0, stderr: 'memex store check: .: 0 errors, 0 warnings\n', stdout: '' });
  });

  it('repairs the frontmatter of a verbatim record and leaves its body byte-identical', async () => {
    const source = `records/sources/an-email--${IDS.d}.md`;
    const body = `Quoted: [[old-name--${IDS.a}]] and [[Some title]].`;
    using tree = createTempTree({
      ...storeFiles(),
      'store.yaml': renderManifest({
        'record-types': { entity: {}, event: {}, assertion: {}, document: { kinds: { source: { verbatim: true } } } },
      }),
      [source]: renderRecord(
        { id: IDS.d, 'record-type': 'document', kind: 'source', title: 'An email', supersedes: `old-name--${IDS.c}` },
        body,
      ),
    });

    await fix(tree, []);

    const fixed = tree.read(source);
    expect(fixed).toContain(`supersedes: a-fact--${IDS.c}\n`);
    expect(fixed.endsWith(`---\n\n${body}\n`)).toBe(true);
  });

  it('reports the same repairs on a dry run and writes nothing', async () => {
    using tree = createTempTree(storeFiles());

    const { exitCode, stderr, stdout } = await fix(tree, ['-n']);

    expect(exitCode).toBe(0);
    expect(stdout.split(/(?<=\n)/)).toStrictEqual(REPAIRS);
    expect(stderr).toBe('memex store fix: would make 5 repairs in 1 record; run without --dry-run to write them\n');
    expect(tree.read(EVENT)).toBe(EVENT_CONTENT);
  });

  it('reports nothing to fix in a repaired store', async () => {
    using tree = createTempTree(storeFiles());
    await fix(tree, []);

    await expect(fix(tree, [])).resolves.toStrictEqual({
      exitCode: 0,
      stderr: 'memex store fix: nothing to fix\n',
      stdout: '',
    });
  });

  it('prints the repairs and the findings as JSON', async () => {
    using tree = createTempTree(storeFiles());

    const { exitCode, stdout } = await fix(tree, ['--json']);

    expect(exitCode).toBe(0);
    const data: unknown = JSON.parse(stdout);
    expect(data).toMatchObject({ findings: [], written: true });
    expect(data).toHaveProperty('repairs.0', {
      path: EVENT,
      field: 'participants/0/entity',
      from: 'jane-doe',
      to: `jane-doe--${IDS.a}`,
    });
    expect(data).toHaveProperty('repairs.3', {
      path: EVENT,
      line: 1,
      from: `[[old-name--${IDS.a}]]`,
      to: `[[jane-doe--${IDS.a}|Jane Doe]]`,
    });
  });

  it('leaves a bare slug that matches several records, and fails', async () => {
    const twin = `records/people/jane-doe--${IDS.d}.md`;
    using tree = createTempTree({ ...storeFiles(), [twin]: person(IDS.d, 'Jane Doe') });

    const { exitCode, stderr } = await fix(tree, []);

    expect(exitCode).toBe(1);
    expect(stderr).toMatch(new RegExp(`^${EVENT}: error unresolved-slug: The bare slug jane-doe `, 'm'));
    expect(tree.read(EVENT)).toContain('  - entity: jane-doe\n');
    expect(tree.read(EVENT)).toContain(`  - entity: jane-doe--${IDS.a}\n`);
  });

  it('repairs only the records under the given path', async () => {
    const other = `records/facts/another-fact--${IDS.d}.md`;
    const otherContent = renderRecord({ id: IDS.d, title: 'Another fact' }, `See [[a-fact--${IDS.c}]].`);
    using tree = createTempTree({ ...storeFiles(), [other]: otherContent });

    const { exitCode, stdout } = await fix(tree, ['records/facts']);

    expect(exitCode).toBe(0);
    expect(stdout).toBe(`${other}: line 1: [[a-fact--${IDS.c}]] -> [[a-fact--${IDS.c}|A fact]]\n`);
    expect(tree.read(EVENT)).toBe(EVENT_CONTENT);
  });

  it('resolves a link in a table cell, and keeps its escaped separator when it rewrites the slug', async () => {
    const table = `| Who |\n| --- |\n| [[jane-doe--${IDS.a}\\|Jane]] [[old-name--${IDS.a}#Bio\\|Jane]] |`;
    using tree = createTempTree({ ...storeFiles(), [FACT]: renderRecord({ id: IDS.c, title: 'A fact' }, table) });

    const { exitCode } = await fix(tree, [FACT]);

    expect(exitCode).toBe(0);
    expect(tree.read(FACT)).toContain(String.raw`| [[jane-doe--${IDS.a}\|Jane]] [[jane-doe--${IDS.a}#Bio\|Jane]] |`);
    expect((await check(tree)).stdout).not.toContain(FACT);
  });

  it('escapes the separator of a label that it adds in a table cell', async () => {
    const table = `| Fact |\n| --- |\n| [[a-fact--${IDS.c}]] |\n\nSee [[a-fact--${IDS.c}]].`;
    using tree = createTempTree({ ...storeFiles(), [PERSON]: renderRecord({ id: IDS.a, title: 'Jane Doe' }, table) });

    await fix(tree, [PERSON]);

    expect(tree.read(PERSON)).toContain(`| [[a-fact--${IDS.c}\\|A fact]] |\n\nSee [[a-fact--${IDS.c}|A fact]].`);
  });

  it('leaves a link in a table cell without a label when the title contains a `|`, and warns', async () => {
    const table = `| Fact |\n| --- |\n| [[a-fact--${IDS.c}]] |`;
    using tree = createTempTree({
      ...storeFiles(),
      [PERSON]: renderRecord({ id: IDS.a, title: 'Jane Doe' }, table),
      [FACT]: renderRecord({ id: IDS.c, title: 'A | B' }),
    });

    const { stderr } = await fix(tree, [PERSON]);

    expect(stderr).toMatch(new RegExp(`^${PERSON}: warning label-not-written: The link on line 3 `, 'm'));
    expect(tree.read(PERSON)).toContain(`| [[a-fact--${IDS.c}]] |`);
  });

  it('leaves a link without a label when the title would break it, and warns', async () => {
    using tree = createTempTree({
      ...storeFiles(),
      [FACT]: renderRecord({ id: IDS.c, title: 'A [bracketed] fact' }),
    });

    const { exitCode, stderr } = await fix(tree, []);

    expect(exitCode).toBe(0);
    expect(stderr).toMatch(new RegExp(`^${EVENT}: warning label-not-written: The link on line 1 `, 'm'));
    expect(tree.read(EVENT)).toContain(`and [[a-fact--${IDS.c}]].`);
  });

  it('leaves a value that it cannot rewrite in place, and warns', async () => {
    const aliased = EVENT_CONTENT.replace(
      '  - entity: jane-doe\n    role: host\n',
      '  - &host\n    entity: jane-doe\n    role: host\n',
    ).replace(`  - entity: old-name--${IDS.a}\n`, '  - *host\n');
    using tree = createTempTree({ ...storeFiles(), [EVENT]: aliased });

    const { exitCode, stderr } = await fix(tree, []);

    expect(exitCode).toBe(0);
    expect(stderr).toMatch(
      new RegExp(`^${EVENT}: warning edit-not-in-place: The value at participants/1/entity is not `, 'm'),
    );
    expect(tree.read(EVENT)).toContain(`  - &host\n    entity: jane-doe--${IDS.a}\n`);
  });

  it('rejects a path that does not exist', async () => {
    using tree = createTempTree(storeFiles());

    const { exitCode, stderr } = await fix(tree, ['records/missing']);

    expect(exitCode).toBe(2);
    expect(stderr).toContain('records/missing: no such file or directory');
  });
});

// region | Helpers

function check(tree: TempTree): Promise<BufferedRun> {
  return runWithBuffers(['store', 'check'], createEffects(tree));
}

function createEffects(tree: TempTree): RunEffects {
  return {
    cwd: () => tree.dir,
    now: () => new Date('2026-01-01T00:00:00Z'),
    readStdin: () => Promise.reject(new Error('Unexpected stdin read')),
    resolveVersion: () => '0.0.0',
  };
}

function fix(tree: TempTree, args: readonly string[]): Promise<BufferedRun> {
  return runWithBuffers(['store', 'fix', ...args], createEffects(tree));
}

function person(id: string, title: string): string {
  return renderRecord({ id, 'record-type': 'entity', kind: 'person', title });
}

function storeFiles(): Record<string, string> {
  return {
    'store.yaml': renderManifest(),
    [PERSON]: person(IDS.a, 'Jane Doe'),
    [EVENT]: EVENT_CONTENT,
    [FACT]: renderRecord({ id: IDS.c, title: 'A fact' }),
  };
}

// endregion | Helpers
