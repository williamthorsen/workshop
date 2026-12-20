import { describe, expect, it } from 'vitest';

import { run } from '../run.ts';
import type { FakeResponse } from '../test-utils/createFakeRequest.ts';
import {
  createHarness,
  readBodyJql,
  readJql,
  runSubcommand,
  SEARCH_ROUTE,
  SPEC_PATH,
  SPEC_WITH_KEY,
  STATUSES,
  UPDATED,
} from '../test-utils/issueListHarness.ts';

const LEDGER_FILE = '/home/.config/thor-jira/work-item-repos.json';

describe('thor-jira issue list', () => {
  describe('the repo column', () => {
    const ledgerFile = '/home/.config/thor-jira/work-item-repos.json';

    it('shows the repos that the ledger records for a listed work item', async () => {
      const harness = createHarness();

      await run(['repo', 'set', 'PROJ-1', 'workshop'], harness.effects);
      const before = harness.readOutput().length;
      await expect(runSubcommand(harness, [])).resolves.toBe(0);

      expect(harness.readOutput().slice(before)).toBe(
        [
          'KEY     SUMMARY  STATUS       REPOS     UPDATED',
          'PROJ-2  Second   In Progress  -         ~11d ago',
          'PROJ-1  First    To Do        workshop  ~11d ago',
          '',
        ].join('\n'),
      );
    });

    it('is an error, before any request, when the ledger is malformed', async () => {
      const harness = createHarness({ files: { [SPEC_PATH]: SPEC_WITH_KEY, [ledgerFile]: '{' } });

      await expect(runSubcommand(harness, [])).resolves.toBe(2);
      expect(harness.readErrors()).toContain(`${ledgerFile} is not valid JSON`);
      expect(harness.calls).toHaveLength(0);
    });
  });

  describe('the repo scope', () => {
    const ledger = {
      [LEDGER_FILE]: JSON.stringify({
        version: 1,
        workItems: { 'OTHER-1': ['workshop'], 'PROJ-1': ['workshop', 'toolbelt'], 'PROJ-2': ['toolbelt'] },
      }),
    };
    const origin = { '/repo': 'git@github.com:owner/workshop.git' };

    it('holds the listing to the work items of the project for which the ledger records --repo', async () => {
      const harness = createHarness({ files: { ...ledger, [SPEC_PATH]: SPEC_WITH_KEY } });

      await expect(runSubcommand(harness, ['--repo', 'workshop'])).resolves.toBe(0);
      expect(readJql(harness)).toBe(
        'project = "PROJ" AND statusCategory != Done AND key in ("PROJ-1") ORDER BY created DESC',
      );
      expect(harness.readErrors()).toBe('');
    });

    it("defaults to the repo named by the working directory's origin, and says so on stderr", async () => {
      const harness = createHarness({ files: { ...ledger, [SPEC_PATH]: SPEC_WITH_KEY }, origins: origin });

      await expect(runSubcommand(harness, [])).resolves.toBe(0);
      expect(readJql(harness)).toContain('AND key in ("PROJ-1")');
      expect(harness.readErrors()).toBe('Listing the work items of workshop; pass --repo all to list every one.\n');
    });

    it("defaults to the name of the registry entry for the clone, which differs from origin's segment", async () => {
      const harness = createHarness({
        files: { ...ledger, [SPEC_PATH]: SPEC_WITH_KEY },
        mainWorktreeRoots: { '/repo': '/home/repos/toolbelt' },
        origins: origin,
        registry: { repos: [{ name: 'toolbelt', path: '~/repos/toolbelt' }] },
      });

      await expect(runSubcommand(harness, [])).resolves.toBe(0);
      expect(readJql(harness)).toContain('AND key in ("PROJ-1", "PROJ-2")');
      expect(harness.readErrors()).toBe('Listing the work items of toolbelt; pass --repo all to list every one.\n');
    });

    it('resolves a linked worktree to the registry name of its main clone', async () => {
      const harness = createHarness({
        cwd: '/home/repos/toolbelt.worktrees/PROJ-9',
        files: { ...ledger, [SPEC_PATH]: SPEC_WITH_KEY },
        mainWorktreeRoots: { '/home/repos/toolbelt.worktrees/PROJ-9': '/home/repos/toolbelt' },
        registry: { repos: [{ name: 'toolbelt', path: '~/repos/toolbelt' }] },
      });

      await runSubcommand(harness, ['--spec', SPEC_PATH]);

      expect(harness.readErrors()).toBe('Listing the work items of toolbelt; pass --repo all to list every one.\n');
    });

    it("falls back to origin's segment for a clone that the registry does not list", async () => {
      const harness = createHarness({
        files: { ...ledger, [SPEC_PATH]: SPEC_WITH_KEY },
        mainWorktreeRoots: { '/repo': '/repo' },
        origins: origin,
        registry: { repos: [{ name: 'toolbelt', path: '~/repos/toolbelt' }] },
      });

      await runSubcommand(harness, []);

      expect(readJql(harness)).toContain('AND key in ("PROJ-1")');
      expect(harness.readErrors()).toBe('Listing the work items of workshop; pass --repo all to list every one.\n');
    });

    it('lists every work item in an unregistered clone without origin', async () => {
      const harness = createHarness({
        files: { ...ledger, [SPEC_PATH]: SPEC_WITH_KEY },
        mainWorktreeRoots: { '/repo': '/repo' },
      });

      await runSubcommand(harness, []);

      expect(readJql(harness)).toBe('project = "PROJ" AND statusCategory != Done ORDER BY created DESC');
      expect(harness.readErrors()).toBe('');
    });

    it('lists every work item for --repo all, even inside a repo', async () => {
      const harness = createHarness({ files: { ...ledger, [SPEC_PATH]: SPEC_WITH_KEY }, origins: origin });

      await runSubcommand(harness, ['--repo', 'all']);

      expect(readJql(harness)).toBe('project = "PROJ" AND statusCategory != Done ORDER BY created DESC');
      expect(harness.readErrors()).toBe('');
    });

    it('lists every work item outside a repo', async () => {
      const harness = createHarness({ files: { ...ledger, [SPEC_PATH]: SPEC_WITH_KEY } });

      await runSubcommand(harness, []);

      expect(readJql(harness)).toBe('project = "PROJ" AND statusCategory != Done ORDER BY created DESC');
    });

    it('prints nothing and sends no request when the ledger records the repo for no work item of the project', async () => {
      const harness = createHarness({ files: { ...ledger, [SPEC_PATH]: SPEC_WITH_KEY } });

      await expect(runSubcommand(harness, ['--repo', 'readyup'])).resolves.toBe(0);
      expect(harness.readOutput()).toBe('');
      expect(harness.calls).toHaveLength(0);
    });

    it.each(['', 'a b', 'a,b'])('refuses a --repo of %j as a usage error', async (repo) => {
      const harness = createHarness();

      await expect(runSubcommand(harness, [`--repo=${repo}`])).resolves.toBe(2);
      expect(harness.calls).toHaveLength(0);
    });
  });

  describe('repo resolution', () => {
    const fieldId = 'customfield_10042';
    const operatorsRoute = 'GET /rest/api/3/jql/autocompletedata';
    const specWithField = JSON.stringify({
      projectKey: 'PROJ',
      repoFieldId: fieldId,
      site: 'spec.atlassian.net',
      statuses: STATUSES,
    });
    const registry = { repos: [{ name: 'workshop', path: '~/repos/workshop' }] };

    it('takes repos from the field, then the worktrees, and records them in the ledger', async () => {
      const harness = createHarness({
        files: { [SPEC_PATH]: specWithField },
        registry,
        routes: { [SEARCH_ROUTE]: answerFieldSearch({ 'PROJ-1': undefined, 'PROJ-2': 'toolbelt' }) },
        worktrees: { '/home/repos/workshop': ['main', 'PROJ-1_fix'] },
      });

      await expect(runSubcommand(harness, ['--repo', 'all'])).resolves.toBe(0);
      expect(harness.readOutput()).toBe(
        [
          'KEY     SUMMARY  STATUS  REPOS     UPDATED',
          'PROJ-2  PROJ-2   To Do   toolbelt  ~11d ago',
          'PROJ-1  PROJ-1   To Do   workshop  ~11d ago',
          '',
        ].join('\n'),
      );
      expect(harness.calls[0]?.body).toMatchObject({ fields: expect.arrayContaining([fieldId]) });
      expect(harness.readErrors()).toBe('Recorded the repos of 2 work items in the ledger.\n');
      expect(JSON.parse(harness.readFile(LEDGER_FILE) ?? '')).toStrictEqual({
        version: 1,
        workItems: { 'PROJ-1': ['workshop'], 'PROJ-2': ['toolbelt'] },
      });
    });

    it('keeps the ledger before the fallbacks, and neither reads the registry nor writes when it has every entry', async () => {
      const harness = createHarness({
        files: {
          [LEDGER_FILE]: JSON.stringify({ version: 1, workItems: { 'PROJ-1': ['a'], 'PROJ-2': ['b'] } }),
          [SPEC_PATH]: specWithField,
        },
        registry,
        routes: { [SEARCH_ROUTE]: answerFieldSearch({ 'PROJ-1': 'x', 'PROJ-2': 'y' }) },
      });
      const before = harness.readFile(LEDGER_FILE);

      await runSubcommand(harness, ['--repo', 'all']);

      expect(harness.readOutput()).toContain('PROJ-2  PROJ-2   To Do   b      ~11d ago');
      expect(harness.registryReads()).toBe(0);
      expect(harness.readFile(LEDGER_FILE)).toBe(before);
      expect(harness.readErrors()).toBe('');
    });

    it('still lists and exits 0 when the ledger cannot be written, and says why on stderr', async () => {
      const harness = createHarness({
        files: { [SPEC_PATH]: specWithField },
        routes: { [SEARCH_ROUTE]: answerFieldSearch({ 'PROJ-1': 'workshop', 'PROJ-2': undefined }) },
        writeFault: new Error("EPERM: operation not permitted, mkdir '/home/.config/thor-jira'"),
      });

      await expect(runSubcommand(harness, ['--repo', 'all'])).resolves.toBe(0);
      expect(harness.readOutput()).toContain('PROJ-1  PROJ-1   To Do   workshop  ~11d ago');
      expect(harness.readErrors()).toBe(
        "Cannot record the repos of 1 work item in the ledger (EPERM: operation not permitted, mkdir '/home/.config/thor-jira'); the listing is complete.\n",
      );
    });

    it('still lists when the registry cannot be listed, and says so once on stderr', async () => {
      const harness = createHarness({
        registry: { failure: 'thor-repo is not on PATH' },
        routes: { [SEARCH_ROUTE]: answerFieldSearch({ 'PROJ-1': undefined, 'PROJ-2': undefined }) },
      });

      await expect(runSubcommand(harness, ['--repo', 'all'])).resolves.toBe(0);
      expect(harness.readOutput()).toContain('PROJ-1');
      expect(harness.readErrors()).toBe(
        'Cannot list the repo registry (thor-repo is not on PATH); skipping local worktrees.\n',
      );
      expect(harness.readFile(LEDGER_FILE)).toBeUndefined();
    });

    it('selects the work items that the repo worktrees encode under --repo', async () => {
      const harness = createHarness({
        registry,
        routes: { [SEARCH_ROUTE]: answerFieldSearch({ 'PROJ-1': undefined }) },
        worktrees: { '/home/repos/workshop': ['PROJ-1_fix'] },
      });

      await expect(runSubcommand(harness, ['--repo', 'workshop'])).resolves.toBe(0);
      expect(readJql(harness)).toBe(
        'project = "PROJ" AND statusCategory != Done AND key in ("PROJ-1") ORDER BY created DESC',
      );
      expect(harness.readOutput()).toContain('PROJ-1  PROJ-1   To Do   workshop');
    });

    it("matches a field that supports = through in on the URLs of the working directory's origin", async () => {
      const harness = createHarness({
        files: { [SPEC_PATH]: specWithField },
        origins: { '/repo': 'git@bitbucket.org:acme/workshop.git' },
        routes: {
          [operatorsRoute]: answerOperators(['=', '!=', 'in']),
          [SEARCH_ROUTE]: answerFieldSearch({ 'PROJ-2': 'https://bitbucket.org/acme/workshop' }),
        },
      });

      await expect(runSubcommand(harness, [])).resolves.toBe(0);
      expect(readJql(harness)).toBe(
        'project = "PROJ" AND statusCategory != Done AND cf[10042] in ("https://bitbucket.org/acme/workshop", "https://bitbucket.org/acme/workshop.git") ORDER BY created DESC',
      );
      expect(harness.readOutput()).toContain('PROJ-2  PROJ-2   To Do   workshop');
      expect(JSON.parse(harness.readFile(LEDGER_FILE) ?? '')).toStrictEqual({
        version: 1,
        workItems: { 'PROJ-2': ['workshop'] },
      });
    });

    it("searches the working directory's origin URLs when the registry name differs from origin's segment", async () => {
      const harness = createHarness({
        files: { [SPEC_PATH]: specWithField },
        mainWorktreeRoots: { '/repo': '/home/repos/workshop' },
        origins: { '/repo': 'git@bitbucket.org:acme/workshop-old.git' },
        registry,
        routes: {
          [operatorsRoute]: answerOperators(['=', '!=', 'in']),
          [SEARCH_ROUTE]: answerFieldSearch({ 'PROJ-2': 'https://bitbucket.org/acme/workshop-old' }),
        },
      });

      await expect(runSubcommand(harness, [])).resolves.toBe(0);
      expect(readJql(harness)).toContain(
        'cf[10042] in ("https://bitbucket.org/acme/workshop-old", "https://bitbucket.org/acme/workshop-old.git")',
      );
      expect(harness.registryReads()).toBe(1);
    });

    it("ORs = matches on the URLs of a registered clone's origin, reading the registry once", async () => {
      const harness = createHarness({
        files: { [SPEC_PATH]: specWithField },
        origins: { '/home/repos/workshop': 'https://bitbucket.org/acme/workshop.git' },
        registry,
        routes: {
          [operatorsRoute]: answerOperators(['=', '!=']),
          [SEARCH_ROUTE]: answerFieldSearch({ 'PROJ-2': 'https://bitbucket.org/acme/workshop.git' }),
        },
      });

      await expect(runSubcommand(harness, ['--repo', 'workshop'])).resolves.toBe(0);
      expect(readJql(harness)).toBe(
        'project = "PROJ" AND statusCategory != Done AND (cf[10042] = "https://bitbucket.org/acme/workshop" OR cf[10042] = "https://bitbucket.org/acme/workshop.git") ORDER BY created DESC',
      );
      expect(harness.readOutput()).toContain('PROJ-2  PROJ-2   To Do   workshop');
      expect(harness.registryReads()).toBe(1);
    });

    it('leaves a field that supports = out of selection, with a note, when no URL is known for the repo', async () => {
      const harness = createHarness({
        files: { [SPEC_PATH]: specWithField },
        routes: { [operatorsRoute]: answerOperators(['=', '!=', 'in']) },
      });

      await expect(runSubcommand(harness, ['--repo', 'workshop'])).resolves.toBe(0);
      expect(harness.readErrors()).toBe(
        `The repo field ${fieldId} supports = but not ~, and no origin URL is known for workshop in the working directory or the repo registry; --repo does not select through it.\n`,
      );
      expect(harness.calls.map(({ method, path }) => `${method} ${path}`)).toStrictEqual([operatorsRoute]);
    });

    it('matches through ~ on the name when the field supports both ~ and =', async () => {
      const harness = createHarness({
        files: { [SPEC_PATH]: specWithField },
        routes: {
          [operatorsRoute]: answerOperators(['=', '~']),
          [SEARCH_ROUTE]: answerFieldSearch({ 'PROJ-2': 'workshop' }),
        },
      });

      await expect(runSubcommand(harness, ['--repo', 'workshop'])).resolves.toBe(0);
      expect(readJql(harness)).toBe(
        'project = "PROJ" AND statusCategory != Done AND cf[10042] ~ "workshop" ORDER BY created DESC',
      );
    });

    it('matches through ~ when the field lacks =, and drops a match that names another repo', async () => {
      const harness = createHarness({
        files: {
          [LEDGER_FILE]: JSON.stringify({ version: 1, workItems: { 'PROJ-3': ['workshop'] } }),
          [SPEC_PATH]: specWithField,
        },
        routes: {
          [operatorsRoute]: answerOperators(['~', '!~']),
          [SEARCH_ROUTE]: answerFieldSearch({ 'PROJ-1': 'workshop-tools', 'PROJ-2': 'workshop', 'PROJ-3': undefined }),
        },
      });

      await expect(runSubcommand(harness, ['--repo', 'workshop'])).resolves.toBe(0);
      expect(readJql(harness)).toBe(
        'project = "PROJ" AND statusCategory != Done AND (key in ("PROJ-3") OR cf[10042] ~ "workshop") ORDER BY created DESC',
      );
      expect(harness.readOutput()).not.toContain('PROJ-1');
      expect(harness.readOutput()).toContain('PROJ-2');
      expect(harness.readOutput()).toContain('PROJ-3');
    });

    it('leaves the field out of selection, with a note, when it supports neither operator', async () => {
      const harness = createHarness({
        files: { [SPEC_PATH]: specWithField },
        routes: { [operatorsRoute]: answerOperators(['in']) },
      });

      await expect(runSubcommand(harness, ['--repo', 'workshop'])).resolves.toBe(0);
      expect(harness.readErrors()).toBe(
        `The repo field ${fieldId} supports neither = nor ~; --repo does not select through it.\n`,
      );
      expect(harness.calls.map(({ method, path }) => `${method} ${path}`)).toStrictEqual([operatorsRoute]);
    });

    it('leaves the field out of selection, with a note naming the id, when the site does not list it', async () => {
      const harness = createHarness({
        files: { [SPEC_PATH]: specWithField },
        routes: { [operatorsRoute]: { json: { visibleFieldNames: [] } } },
      });

      await expect(runSubcommand(harness, ['--repo', 'workshop'])).resolves.toBe(0);
      expect(harness.readErrors()).toBe(
        `The repo field ${fieldId} is not listed by the site, or not visible to this account; --repo does not select through it.\n`,
      );
      expect(harness.calls.map(({ method, path }) => `${method} ${path}`)).toStrictEqual([operatorsRoute]);
    });
  });
});

// region | Helpers
/**
 * Builds a search route that returns a To Do work item for each key, newest first, whose repo field holds the given
 * value, and that answers the children search with no children.
 */
function answerFieldSearch(fieldValues: Record<string, unknown>): (body: unknown) => FakeResponse {
  return (body) =>
    readBodyJql(body)?.startsWith('parent in') === true
      ? { json: { issues: [] } }
      : {
          json: {
            issues: Object.entries(fieldValues)
              .toReversed()
              .map(([key, value]) => ({
                fields: { customfield_10042: value, status: { name: 'To Do' }, summary: key, updated: UPDATED },
                key,
              })),
          },
        };
}

/** Answers a JQL reference-data read with one custom field, `cf[10042]`, that supports the given operators. */
function answerOperators(operators: readonly string[]): FakeResponse {
  return { json: { visibleFieldNames: [{ cfid: 'cf[10042]', operators, value: 'cf[10042]' }] } };
}
// endregion | Helpers
