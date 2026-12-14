import { describe, expect, it } from 'vitest';

import { run } from '../run.ts';
import { createRunHarness, type RunHarness } from '../test-utils/createRunHarness.ts';

const LEDGER_FILE = '/home/.config/thor-jira/work-item-repos.json';

describe('thor-jira repo', () => {
  it('describes the commands and the ledger in its help', async () => {
    const harness = createRunHarness();

    await expect(run(['repo', '--help'], harness.effects)).resolves.toBe(0);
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

    it('requires at least one repo', async () => {
      const harness = createRunHarness();

      await expect(run(['repo', 'set', 'PROJ-1'], harness.effects)).resolves.toBe(2);
      expect(harness.readErrors()).toContain('Missing argument: <repos>');
      expect(harness.readFile(LEDGER_FILE)).toBeUndefined();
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

/** Runs `repo show` for a key, returning its exit code and only the output that it wrote. */
async function runShow(harness: RunHarness, key: string): Promise<{ code: number; output: string }> {
  const before = harness.readOutput().length;
  const code = await run(['repo', 'show', key], harness.effects);

  return { code, output: harness.readOutput().slice(before) };
}

// endregion | Helpers
