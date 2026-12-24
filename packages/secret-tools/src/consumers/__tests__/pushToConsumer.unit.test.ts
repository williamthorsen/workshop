import { describe, expect, it } from 'vitest';

import { type PushOptions, pushToConsumer } from '../pushToConsumer.ts';
import {
  createFakeConsumerClis,
  type FakeConsumerClis,
  type FakeVercelEntry,
} from '../test-utils/createFakeConsumerClis.ts';

const SECRET = 'SENTINEL-7f3a';
const GITHUB = 'github:owner/repo/TOKEN';
const VERCEL = 'vercel:team/project/TOKEN';
const NOW = new Date('2026-12-23T15:00:00.500Z');
const SINGLE_ENTRY: FakeVercelEntry = { createdAt: 1, key: 'TOKEN', target: ['production', 'preview'], updatedAt: 5 };

describe(pushToConsumer, () => {
  describe('a GitHub consumer', () => {
    it('sets the Actions secret with the value on stdin, returning the time of the push', () => {
      const clis = createFakeConsumerClis();

      expect(pushToConsumer(GITHUB, SECRET, createOptions(clis))).toStrictEqual({
        address: GITHUB,
        pushedAt: '2026-12-23T15:00:00Z',
        status: 'pushed',
      });
      expect(clis.calls).toStrictEqual([
        { args: ['secret', 'set', 'TOKEN', '--repo', 'owner/repo'], program: 'gh', stdin: SECRET },
      ]);
      expect(clis.githubSecrets.get('owner/repo/TOKEN')).toBe(SECRET);
    });

    it('runs nothing under a dry run', () => {
      const clis = createFakeConsumerClis();

      expect(pushToConsumer(GITHUB, SECRET, createOptions(clis, { dryRun: true }))).toStrictEqual({
        address: GITHUB,
        status: 'would-push',
      });
      expect(clis.calls).toStrictEqual([]);
    });
  });

  describe('a #username consumer', () => {
    it('writes the variable that the address names, with the value on stdin', () => {
      const clis = createFakeConsumerClis();

      expect(pushToConsumer(`${VERCEL}#username`, 'AKIAEXAMPLE', createOptions(clis))).toMatchObject({
        address: `${VERCEL}#username`,
        status: 'pushed',
      });
      expect(clis.calls.filter(({ args }) => args[1] === 'add')).toStrictEqual([
        expect.objectContaining({ args: expect.arrayContaining(['TOKEN']), stdin: 'AKIAEXAMPLE' }),
      ]);
      expect(JSON.stringify(clis.calls.map(({ args }) => args))).not.toContain('AKIAEXAMPLE');
    });

    it.each([
      ['a push', false],
      ['a dry run', true],
    ])('fails %s without a username before running anything', (_label, dryRun) => {
      const clis = createFakeConsumerClis();

      expect(pushToConsumer(`${GITHUB}#username`, undefined, createOptions(clis, { dryRun }))).toStrictEqual({
        address: `${GITHUB}#username`,
        detail: 'the item does not have a username',
        status: 'failed',
      });
      expect(clis.calls).toStrictEqual([]);
    });
  });

  describe('a Vercel consumer', () => {
    it('lists the entries, writes the sensitive variable on stdin, and confirms the new entry', () => {
      const clis = createFakeConsumerClis({ vercelEntries: { 'team/project': [SINGLE_ENTRY] } });

      expect(pushToConsumer(VERCEL, SECRET, createOptions(clis))).toMatchObject({ status: 'pushed' });
      expect(clis.calls).toStrictEqual([
        { args: ['env', 'ls', '--project', 'project', '--json', '--scope', 'team'], program: 'vercel' },
        {
          args: [
            'env',
            'add',
            'TOKEN',
            '--environment',
            'production,preview',
            '--sensitive',
            '--force',
            '--yes',
            '--project',
            'project',
            '--scope',
            'team',
          ],
          program: 'vercel',
          stdin: SECRET,
        },
        { args: ['env', 'ls', '--project', 'project', '--json', '--scope', 'team'], program: 'vercel' },
      ]);
    });

    it('creates a variable that the project does not have', () => {
      const clis = createFakeConsumerClis();

      expect(pushToConsumer(VERCEL, SECRET, createOptions(clis))).toMatchObject({ status: 'pushed' });
      expect(clis.projects.get('team/project')).toHaveLength(1);
    });

    it('refuses a variable whose entries one write cannot replace, naming the entries and writing nothing', () => {
      const clis = createFakeConsumerClis({
        vercelEntries: {
          'team/project': [
            { createdAt: 1, key: 'TOKEN', target: ['production'], updatedAt: 1 },
            { createdAt: 1, key: 'TOKEN', target: ['preview'], updatedAt: 1 },
          ],
        },
      });

      expect(pushToConsumer(VERCEL, SECRET, createOptions(clis))).toStrictEqual({
        address: VERCEL,
        detail:
          'TOKEN in project has entries for [production] and [preview], which one write for Production and Preview ' +
          'cannot replace; remove them with vercel env rm TOKEN --environment production --project project --scope ' +
          'team and vercel env rm TOKEN --environment preview --project project --scope team, then run the command ' +
          'again',
        status: 'failed',
      });
      expect(clis.calls.map(({ args }) => args[1])).toStrictEqual(['ls']);
    });

    it('stops after the layout check under a dry run', () => {
      const clis = createFakeConsumerClis({ vercelEntries: { 'team/project': [SINGLE_ENTRY] } });

      expect(pushToConsumer(VERCEL, SECRET, createOptions(clis, { dryRun: true }))).toStrictEqual({
        address: VERCEL,
        status: 'would-push',
      });
      expect(clis.calls.map(({ args }) => args[1])).toStrictEqual(['ls']);
    });

    it('fails when the listing after the write does not show a changed entry', () => {
      const clis = createFakeConsumerClis({ vercelEntries: { 'team/project': [SINGLE_ENTRY] } });
      const options = createOptions(clis);
      let listings = 0;
      const runCli: PushOptions['runCli'] = (program, args, cliOptions) => {
        if (args[1] === 'ls') listings += 1;
        const result = clis.runCli(program, args, cliOptions);
        // Answer the second listing with the entry as it was before the write.
        return listings === 2 && args[1] === 'ls'
          ? { kind: 'ran', status: 0, stderr: '', stdout: JSON.stringify({ envs: [SINGLE_ENTRY] }) }
          : result;
      };

      expect(pushToConsumer(VERCEL, SECRET, { ...options, runCli })).toStrictEqual({
        address: VERCEL,
        detail:
          'could not confirm that TOKEN in project holds the new value: vercel env ls lists an entry for ' +
          '[production, preview]',
        status: 'failed',
      });
    });

    it('fails on a listing that is not the shape that vercel prints', () => {
      const runCli: PushOptions['runCli'] = () => ({ kind: 'ran', status: 0, stderr: '', stdout: '[]' });

      expect(pushToConsumer(VERCEL, SECRET, { ...createOptions(createFakeConsumerClis()), runCli })).toStrictEqual({
        address: VERCEL,
        detail: 'vercel env ls returned output of an unexpected shape',
        status: 'failed',
      });
    });
  });

  describe('a failure', () => {
    it.each([
      ['gh', GITHUB],
      ['vercel', VERCEL],
    ] as const)('names the missing %s and its install', (program, address) => {
      const clis = createFakeConsumerClis({ missing: [program] });
      const product = program === 'gh' ? 'the GitHub CLI' : 'the Vercel CLI';

      expect(pushToConsumer(address, SECRET, createOptions(clis))).toStrictEqual({
        address,
        detail: `${program} is not on PATH; install ${product}`,
        status: 'failed',
      });
    });

    it('reports the last line of stderr of a program that exits non-zero', () => {
      const clis = createFakeConsumerClis({
        failures: { 'gh secret set': { status: 1, stderr: 'warning\nHTTP 404: Not Found\n\n' } },
      });

      expect(pushToConsumer(GITHUB, SECRET, createOptions(clis))).toStrictEqual({
        address: GITHUB,
        detail: 'HTTP 404: Not Found',
        status: 'failed',
      });
    });

    it('names the exit status of a program that exits non-zero without a report', () => {
      const clis = createFakeConsumerClis({ failures: { 'vercel env add': { status: 4, stderr: '' } } });

      expect(pushToConsumer(VERCEL, SECRET, createOptions(clis))).toMatchObject({ detail: 'vercel exited 4' });
    });

    it('withholds a report that contains the value', () => {
      const clis = createFakeConsumerClis({
        failures: { 'gh secret set': { status: 1, stderr: `could not encrypt ${SECRET}\n` } },
      });

      const outcome = pushToConsumer(GITHUB, SECRET, createOptions(clis));

      expect(outcome).toStrictEqual({
        address: GITHUB,
        detail: 'gh exited 1; its report is withheld, since it may contain the secret',
        status: 'failed',
      });
    });

    it('reports a program that could not run to an exit', () => {
      const runCli: PushOptions['runCli'] = () => ({ kind: 'failed', detail: 'was killed by SIGTERM' });

      expect(pushToConsumer(GITHUB, SECRET, { ...createOptions(createFakeConsumerClis()), runCli })).toMatchObject({
        detail: 'gh was killed by SIGTERM',
      });
    });

    it('fails an address that is not a consumer address, running nothing', () => {
      const clis = createFakeConsumerClis();

      expect(pushToConsumer('typed in the app', SECRET, createOptions(clis))).toStrictEqual({
        address: 'typed in the app',
        detail:
          'not a consumer address; a consumer is addressed as github:<owner>/<repo>/<NAME> or ' +
          'vercel:<team>/<project>/<NAME>',
        status: 'failed',
      });
      expect(clis.calls).toStrictEqual([]);
    });
  });
});

// region | Helpers

/** Builds the options of a push over the fakes, at `NOW`. */
function createOptions(clis: FakeConsumerClis, overrides: Partial<PushOptions> = {}): PushOptions {
  return { dryRun: false, now: () => NOW, runCli: clis.runCli, ...overrides };
}

// endregion | Helpers
