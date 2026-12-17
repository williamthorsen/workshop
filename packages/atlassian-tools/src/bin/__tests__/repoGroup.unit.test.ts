import { describe, expect, it } from 'vitest';

import { run } from '../run.ts';
import { createRunHarness, type RunHarness } from '../test-utils/createRunHarness.ts';

const LEDGER_FILE = '/home/.config/thor-jira/work-item-repos.json';

describe('thor-jira repo', () => {
  it('describes the commands and the ledger in its help', async () => {
    const harness = createRunHarness();

    await expect(run(['repo', '--help'], harness.effects)).resolves.toBe(0);
    expect(harness.readOutput()).toContain('rename');
    expect(harness.readOutput()).toContain('set');
    expect(harness.readOutput()).toContain('show');
    expect(harness.readOutput()).toContain('~/.config/thor-jira/work-item-repos.json');
  });

  describe('set', () => {
    it('records the repos for a key, which show prints one per line', async () => {
      const harness = createRunHarness();

      await expect(run(['repo', 'set', 'PROJ-1', 'workshop', 'toolbelt'], harness.effects)).resolves.toBe(0);
      expect(harness.readOutput()).toBe('Recorded PROJ-1: workshop, toolbelt.\n');

      await expect(runShow(harness, 'PROJ-1')).resolves.toStrictEqual({ code: 0, output: 'workshop\ntoolbelt\n' });
    });

    it('replaces an earlier entry and keeps the entries of other keys', async () => {
      const harness = createRunHarness();

      await run(['repo', 'set', 'PROJ-1', 'workshop'], harness.effects);
      await run(['repo', 'set', 'PROJ-2', 'toolbelt'], harness.effects);
      await run(['repo', 'set', 'PROJ-1', 'showroom'], harness.effects);

      await expect(runShow(harness, 'PROJ-1')).resolves.toStrictEqual({ code: 0, output: 'showroom\n' });
      await expect(runShow(harness, 'PROJ-2')).resolves.toStrictEqual({ code: 0, output: 'toolbelt\n' });
    });

    it('upper-cases the key and records a repo named twice once, in first-named order', async () => {
      const harness = createRunHarness();

      await run(['repo', 'set', 'proj-1', 'workshop', 'toolbelt', 'workshop'], harness.effects);

      await expect(runShow(harness, 'PROJ-1')).resolves.toStrictEqual({ code: 0, output: 'workshop\ntoolbelt\n' });
    });

    it.each(['PROJ', '1PROJ-1', 'PROJ-0', 'PROJ-1a'])('refuses the key %j without writing', async (key) => {
      const harness = createRunHarness();

      await expect(run(['repo', 'set', key, 'workshop'], harness.effects)).resolves.toBe(2);
      expect(harness.readErrors()).toContain(`Invalid work item key: ${key}.`);
      expect(harness.readFile(LEDGER_FILE)).toBeUndefined();
    });

    it.each(['', 'two words', 'a,b'])('refuses the repo name %j without writing', async (repo) => {
      const harness = createRunHarness();

      await expect(run(['repo', 'set', 'PROJ-1', repo], harness.effects)).resolves.toBe(2);
      expect(harness.readErrors()).toContain(`Invalid repo name: ${JSON.stringify(repo)}.`);
      expect(harness.readFile(LEDGER_FILE)).toBeUndefined();
    });

    it('refuses to record without repos outside a repo that resolves to a name', async () => {
      const harness = createRunHarness();

      await expect(run(['repo', 'set', 'PROJ-1'], harness.effects)).resolves.toBe(2);
      expect(harness.readErrors()).toContain(
        'No repo to record for PROJ-1: pass one, or run repo set in a clone that the repo registry lists or that has an origin remote.',
      );
      expect(harness.readFile(LEDGER_FILE)).toBeUndefined();
    });

    it("records the registry name of the working directory's clone when no repo is given", async () => {
      const harness = createRunHarness({
        mainWorktreeRoots: { '/repo': '/home/repos/workshop' },
        origins: { '/repo': 'git@github.com:owner/workshop-old.git' },
        registry: { repos: [{ name: 'workshop', path: '~/repos/workshop' }] },
      });

      await expect(run(['repo', 'set', 'proj-1'], harness.effects)).resolves.toBe(0);
      expect(harness.readOutput()).toBe('Recorded PROJ-1: workshop.\n');
      expect(readWorkItems(harness)).toStrictEqual({ 'PROJ-1': ['workshop'] });
    });

    it("records origin's name with a note when the registry cannot be listed", async () => {
      const harness = createRunHarness({
        mainWorktreeRoots: { '/repo': '/repo' },
        origins: { '/repo': 'git@github.com:owner/workshop.git' },
        registry: { failure: 'thor-repo is not on PATH' },
      });

      await expect(run(['repo', 'set', 'PROJ-1'], harness.effects)).resolves.toBe(0);
      expect(harness.readErrors()).toBe(
        "Cannot list the repo registry (thor-repo is not on PATH); recorded workshop from origin's URL.\n",
      );
      expect(readWorkItems(harness)).toStrictEqual({ 'PROJ-1': ['workshop'] });
    });

    it('names the registry failure when it refuses', async () => {
      const harness = createRunHarness({
        mainWorktreeRoots: { '/repo': '/repo' },
        registry: { failure: 'thor-repo is not on PATH' },
      });

      await expect(run(['repo', 'set', 'PROJ-1'], harness.effects)).resolves.toBe(2);
      expect(harness.readErrors()).toContain('The repo registry could not be listed (thor-repo is not on PATH).');
    });

    it('fails when the ledger cannot be written', async () => {
      const fault = new Error("EPERM: operation not permitted, mkdir '/home/.config/thor-jira'");
      const harness = createRunHarness({ writeFault: fault });

      await expect(run(['repo', 'set', 'PROJ-1', 'workshop'], harness.effects)).rejects.toBe(fault);
      expect(harness.readOutput()).toBe('');
    });

    it('refuses to replace a malformed ledger', async () => {
      const harness = createRunHarness({ files: { [LEDGER_FILE]: '{' } });

      await expect(run(['repo', 'set', 'PROJ-1', 'workshop'], harness.effects)).resolves.toBe(2);
      expect(harness.readErrors()).toContain(`${LEDGER_FILE} is not valid JSON`);
      expect(harness.readFile(LEDGER_FILE)).toBe('{');
    });
  });

  describe('rename', () => {
    it('replaces the name in every record, merging a duplicate, and counts the records that changed', async () => {
      const harness = createRunHarness({
        files: {
          [LEDGER_FILE]: JSON.stringify({
            version: 1,
            workItems: {
              'PROJ-1': ['workshop-old', 'toolbelt'],
              'PROJ-2': ['workshop', 'workshop-old'],
              'PROJ-3': ['toolbelt'],
            },
          }),
        },
      });

      await expect(run(['repo', 'rename', 'workshop-old', 'workshop'], harness.effects)).resolves.toBe(0);
      expect(harness.readOutput()).toBe('Renamed workshop-old to workshop in 2 work items.\n');
      expect(readWorkItems(harness)).toStrictEqual({
        'PROJ-1': ['workshop', 'toolbelt'],
        'PROJ-2': ['workshop'],
        'PROJ-3': ['toolbelt'],
      });
    });

    it('leaves the ledger unwritten when no record lists the old name', async () => {
      const ledger = JSON.stringify({ version: 1, workItems: { 'PROJ-1': ['toolbelt'] } });
      const harness = createRunHarness({ files: { [LEDGER_FILE]: ledger } });

      await expect(run(['repo', 'rename', 'workshop-old', 'workshop'], harness.effects)).resolves.toBe(0);
      expect(harness.readOutput()).toBe('No work item records workshop-old; the ledger is unchanged.\n');
      expect(harness.readFile(LEDGER_FILE)).toBe(ledger);
    });

    it.each([
      ['a b', 'workshop'],
      ['workshop', 'a,b'],
      ['workshop', 'workshop'],
    ])('refuses %j renamed to %j as a usage error', async (from, to) => {
      const harness = createRunHarness();

      await expect(run(['repo', 'rename', from, to], harness.effects)).resolves.toBe(2);
      expect(harness.readFile(LEDGER_FILE)).toBeUndefined();
    });
  });

  describe('show', () => {
    it('exits 1 with a notice when no ledger exists', async () => {
      await expect(runShow(createRunHarness(), 'PROJ-1')).resolves.toStrictEqual({
        code: 1,
        output: 'No repo is recorded for PROJ-1.\n',
      });
    });

    it('exits 1 with a notice for a key that the ledger does not record', async () => {
      const harness = createRunHarness();
      await run(['repo', 'set', 'PROJ-2', 'workshop'], harness.effects);

      await expect(runShow(harness, 'proj-1')).resolves.toMatchObject({
        code: 1,
        output: expect.stringMatching(/PROJ-1\.\n$/),
      });
    });
  });
});

// region | Helpers

/** Reads the ledger's work items as the run left them. */
function readWorkItems(harness: RunHarness): unknown {
  const parsed: unknown = JSON.parse(harness.readFile(LEDGER_FILE) ?? '{}');

  return typeof parsed === 'object' && parsed !== null && 'workItems' in parsed ? parsed.workItems : undefined;
}

/** Runs `repo show` for a key, returning its exit code and only the output that it wrote. */
async function runShow(harness: RunHarness, key: string): Promise<{ code: number; output: string }> {
  const before = harness.readOutput().length;
  const code = await run(['repo', 'show', key], harness.effects);

  return { code, output: harness.readOutput().slice(before) };
}

// endregion | Helpers
