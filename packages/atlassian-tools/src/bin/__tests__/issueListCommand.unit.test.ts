import { describe, expect, it } from 'vitest';

import { run } from '../run.ts';
import type { FakeResponse, FakeRoutes } from '../test-utils/createFakeRequest.ts';
import { createRunHarness, type HarnessOptions } from '../test-utils/createRunHarness.ts';

const LEDGER_FILE = '/home/.config/thor-jira/work-item-repos.json';
const SEARCH_ROUTE = 'POST /rest/api/3/search/jql';
const SPEC_PATH = '/repo/jira-project-spec.json';
const STATUSES = [{ category: 'TODO', name: 'To Do' }];
const UPDATED = '2026-12-01T10:00:00.000+0000';

const SPEC_WITH_KEY = JSON.stringify({ projectKey: 'PROJ', site: 'spec.atlassian.net', statuses: STATUSES });
const SPEC_WITHOUT_KEY = JSON.stringify({ site: 'spec.atlassian.net', statuses: STATUSES });

describe('thor-jira issue list', () => {
  it('prints the help for which it is asked', async () => {
    const harness = createHarness();

    await expect(runSubcommand(harness, ['--help'])).resolves.toBe(0);
    expect(harness.readOutput()).toContain('Usage: thor-jira issue list [options]');
    expect(harness.readOutput()).toContain('-L, --limit <n>');
  });

  it("lists the open work items of the spec's project, newest first, one line each", async () => {
    const harness = createHarness();

    await expect(runSubcommand(harness, [])).resolves.toBe(0);
    expect(harness.readOutput()).toBe(
      [
        'KEY     SUMMARY  STATUS       UPDATED',
        'PROJ-2  Second   In Progress  ~11d ago',
        'PROJ-1  First    To Do        ~11d ago',
        '',
      ].join('\n'),
    );
    expect(harness.calls[0]?.body).toStrictEqual({
      fields: ['issuelinks', 'parent', 'status', 'subtasks', 'summary', 'updated'],
      jql: 'project = "PROJ" AND statusCategory != Done ORDER BY created DESC',
      maxResults: 20,
    });
  });

  it("shows each work item's parent, open blockers, and children", async () => {
    const harness = createHarness({ routes: { [SEARCH_ROUTE]: answerRelatedSearch } });

    await expect(runSubcommand(harness, [])).resolves.toBe(0);
    expect(harness.readOutput()).toBe(
      [
        'KEY       SUMMARY  STATUS       PARENT  BLOCKERS  UPDATED',
        'PROJ-3    Third    To Do        PROJ-2  PROJ-1    ~11d ago',
        'PROJ-2 ☂  Second   In Progress  -       -         ~11d ago',
        '',
      ].join('\n'),
    );
  });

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

  it('authenticates with a token stored by tb-jira under the default keychain service', async () => {
    // The service is a literal so that an upgrade which renames the library default fails here.
    const harness = createHarness({
      env: { JIRA_EMAIL: 'someone@example.com' },
      stored: { 'someone@example.com|toolbelt.atlassian.jira': 'stored-token' },
    });

    await expect(runSubcommand(harness, [])).resolves.toBe(0);
    expect(harness.transportOptions()?.token).toBe('stored-token');
  });

  it('authenticates with a token that auth set stored', async () => {
    const harness = createHarness({ env: { JIRA_EMAIL: 'someone@example.com' }, stdin: 'piped-token\n' });

    await expect(run(['auth', 'set'], harness.effects)).resolves.toBe(0);
    await expect(runSubcommand(harness, [])).resolves.toBe(0);
    expect(harness.transportOptions()?.token).toBe('piped-token');
  });

  it('lists the project named by --project in preference to the spec', async () => {
    const harness = createHarness();

    await runSubcommand(harness, ['--project', 'OTHER']);

    expect(readJql(harness)).toBe('project = "OTHER" AND statusCategory != Done ORDER BY created DESC');
  });

  it.each([['--limit'], ['-L']])('takes the limit from %s', async (flag) => {
    const harness = createHarness();

    await runSubcommand(harness, [flag, '5']);

    expect(harness.calls[0]?.body).toMatchObject({ maxResults: 5 });
  });

  it.each(['0', '-1', '1.5', 'ten'])('refuses a limit of %j as a usage error', async (limit) => {
    const harness = createHarness();

    await expect(runSubcommand(harness, [`--limit=${limit}`])).resolves.toBe(2);
    expect(harness.readErrors()).toContain('--limit takes a positive integer.');
    expect(harness.calls).toHaveLength(0);
  });

  it('refuses an empty limit as a usage error', async () => {
    const harness = createHarness();

    await expect(runSubcommand(harness, ['--limit='])).resolves.toBe(2);
    expect(harness.readErrors()).toContain('Missing value for option: --limit');
    expect(harness.calls).toHaveLength(0);
  });

  it.each([
    ['closed', 'project = "PROJ" AND statusCategory = Done ORDER BY created DESC'],
    ['all', 'project = "PROJ" ORDER BY created DESC'],
  ])('selects work items by --state %s', async (state, jql) => {
    const harness = createHarness();

    await runSubcommand(harness, ['--state', state]);

    expect(readJql(harness)).toBe(jql);
  });

  it('refuses an unknown state as a usage error', async () => {
    const harness = createHarness();

    await expect(runSubcommand(harness, ['--state', 'done'])).resolves.toBe(2);
    expect(harness.readErrors()).toContain('Invalid value for --state: done. Expected one of: all, closed, open');
  });

  it('prints nothing and exits 0 when nothing matches', async () => {
    const harness = createHarness({ routes: { [SEARCH_ROUTE]: { json: { issues: [] } } } });

    await expect(runSubcommand(harness, [])).resolves.toBe(0);
    expect(harness.readOutput()).toBe('');
  });

  it('exits 4 without a help pointer when the search response cannot be read', async () => {
    const harness = createHarness({ routes: { [SEARCH_ROUTE]: { json: {} } } });

    await expect(runSubcommand(harness, [])).resolves.toBe(4);
    expect(harness.readErrors()).toMatch(
      /^thor-jira: .*returned no 'issues' array\. The response came from https:\/\//,
    );
    expect(harness.readErrors()).not.toContain('--help');
  });

  it('issues nothing but reads, which a listing never needs', async () => {
    const harness = createHarness({ readOnly: true });

    await expect(runSubcommand(harness, [])).resolves.toBe(0);
  });

  describe('without a project key', () => {
    it('names the spec that it read, which does not set one', async () => {
      const harness = createHarness({ files: { [SPEC_PATH]: SPEC_WITHOUT_KEY } });

      await expect(runSubcommand(harness, [])).resolves.toBe(2);
      expect(harness.readErrors()).toContain(
        `A project key is required: pass --project, or set \`projectKey\` in the spec; ${SPEC_PATH} does not set \`projectKey\`.`,
      );
      expect(harness.calls).toHaveLength(0);
    });

    it('names the directory from which the search found no spec', async () => {
      const harness = createHarness({ files: {} });

      await expect(runSubcommand(harness, [])).resolves.toBe(2);
      expect(harness.readErrors()).toContain('the search found no jira-project-spec.json at or above /repo.');
    });

    it('resolves the key before the credential, so that a missing key opens no keychain', async () => {
      const harness = createHarness({ env: {}, files: {} });

      await runSubcommand(harness, []);

      expect(harness.secretReads()).toBe(0);
      expect(harness.readErrors()).toContain('A project key is required');
    });
  });

  describe('the spec', () => {
    it('is optional when the flags and the environment supply everything', async () => {
      const harness = createHarness({
        env: { JIRA_API_TOKEN: 'a-token', JIRA_EMAIL: 'someone@example.com', JIRA_SITE: 'env.atlassian.net' },
        files: {},
      });

      await expect(runSubcommand(harness, ['--project', 'PROJ'])).resolves.toBe(0);
      expect(harness.fetchedUrls()).toStrictEqual(['https://env.atlassian.net/_edge/tenant_info']);
    });

    it('supplies the site when neither the flag nor the environment does', async () => {
      const harness = createHarness();

      await runSubcommand(harness, []);

      expect(harness.fetchedUrls()).toStrictEqual(['https://spec.atlassian.net/_edge/tenant_info']);
    });

    it('is an error when --spec names one that cannot be read', async () => {
      const harness = createHarness();

      await expect(runSubcommand(harness, ['--project', 'PROJ', '--spec', '/missing.json'])).resolves.toBe(2);
      expect(harness.readErrors()).toContain("No fake file at '/missing.json'.");
    });
  });

  it('points a usage error at the help of issue list', async () => {
    const harness = createHarness();

    await runSubcommand(harness, ['--nope']);

    expect(harness.readErrors()).toContain("Try 'thor-jira issue list --help'.");
  });

  it('propagates an error that it does not anticipate', async () => {
    const bug = new TypeError('request is not a function');
    const harness = createHarness();
    const effects = {
      ...harness.effects,
      createRequest: () => {
        throw bug;
      },
    };

    await expect(run(['issue', 'list'], effects)).rejects.toBe(bug);
  });
});

describe('thor-jira issue', () => {
  it('prints the help for which it is asked', async () => {
    const harness = createHarness();

    await expect(run(['issue', '--help'], harness.effects)).resolves.toBe(0);
    expect(harness.readOutput()).toContain('Usage: thor-jira issue [options] <command>');
  });

  it.each([
    [[], 'thor-jira: A command is required.'],
    [['nope'], 'thor-jira: Unknown command: nope'],
    [['--nope'], 'thor-jira: Unknown option: --nope'],
  ])('reports %j as a usage error pointing at the help of issue', async (args, message) => {
    const harness = createHarness();

    await expect(run(['issue', ...args], harness.effects)).resolves.toBe(2);
    expect(harness.readErrors()).toBe(`${message}\nTry 'thor-jira issue --help'.\n`);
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

/**
 * Answers the search with a child, PROJ-3, blocked by an open PROJ-1 and a done PROJ-4, and its parent, PROJ-2, and
 * answers the children search with PROJ-3.
 */
function answerRelatedSearch(body: unknown): FakeResponse {
  if (readBodyJql(body)?.startsWith('parent in') === true) {
    return { json: { issues: [{ fields: { parent: { key: 'PROJ-2' } }, key: 'PROJ-3' }] } };
  }

  return {
    json: {
      issues: [
        {
          fields: {
            issuelinks: [buildBlockerLink('PROJ-1', 'indeterminate'), buildBlockerLink('PROJ-4', 'done')],
            parent: { key: 'PROJ-2' },
            status: { name: 'To Do' },
            summary: 'Third',
            updated: UPDATED,
          },
          key: 'PROJ-3',
        },
        { fields: { status: { name: 'In Progress' }, summary: 'Second', updated: UPDATED }, key: 'PROJ-2' },
      ],
    },
  };
}

/** Builds an inward link of Jira Cloud's built-in "Blocks" type from a blocker in a status category. */
function buildBlockerLink(key: string, category: string): unknown {
  return { inwardIssue: { fields: { status: { statusCategory: { key: category } } }, key }, type: { id: '10000' } };
}

/**
 * Builds the search route, which returns two work items in the order in which the search lists them, and answers
 * the children search with no children.
 */
function buildRoutes(): FakeRoutes {
  return {
    [SEARCH_ROUTE]: (body) =>
      readBodyJql(body)?.startsWith('parent in') === true
        ? { json: { issues: [] } }
        : {
            json: {
              issues: [
                { fields: { status: { name: 'In Progress' }, summary: 'Second', updated: UPDATED }, key: 'PROJ-2' },
                { fields: { status: { name: 'To Do' }, summary: 'First', updated: UPDATED }, key: 'PROJ-1' },
              ],
            },
          },
  };
}

/** Builds a harness with a credential in the environment, a spec naming a project, and a search route. */
function createHarness(options: HarnessOptions = {}): ReturnType<typeof createRunHarness> {
  return createRunHarness({
    env: { JIRA_API_TOKEN: 'a-token', JIRA_EMAIL: 'someone@example.com' },
    files: { [SPEC_PATH]: SPEC_WITH_KEY },
    ...options,
    routes: { ...buildRoutes(), ...options.routes },
  });
}

/** Reads the JQL of a search request body. */
function readBodyJql(body: unknown): string | undefined {
  return typeof body === 'object' && body !== null && 'jql' in body && typeof body.jql === 'string'
    ? body.jql
    : undefined;
}

/** Reads the JQL of the first search that the run issued. */
function readJql(harness: ReturnType<typeof createRunHarness>): string | undefined {
  return readBodyJql(harness.calls.find(({ path }) => path.startsWith('/rest/api/3/search/jql'))?.body);
}

/** Runs `issue list` through the whole command line, so that dispatch is exercised alongside it. */
async function runSubcommand(harness: ReturnType<typeof createRunHarness>, args: string[]): Promise<number> {
  return await run(['issue', 'list', ...args], harness.effects);
}
// endregion | Helpers
