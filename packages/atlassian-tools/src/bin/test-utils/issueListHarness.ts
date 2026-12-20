import { run } from '../run.ts';
import type { FakeRoutes } from './createFakeRequest.ts';
import { createRunHarness, type HarnessOptions } from './createRunHarness.ts';

export const SEARCH_ROUTE = 'POST /rest/api/3/search/jql';
export const SPEC_PATH = '/repo/jira-project-spec.json';
export const STATUSES = [{ category: 'TODO', name: 'To Do' }];
export const SPEC_WITH_KEY = JSON.stringify({ projectKey: 'PROJ', site: 'spec.atlassian.net', statuses: STATUSES });
export const UPDATED = '2026-12-01T10:00:00.000+0000';

/** Builds a harness with a credential in the environment, a spec naming a project, and a search route. */
export function createHarness(options: HarnessOptions = {}): ReturnType<typeof createRunHarness> {
  return createRunHarness({
    env: { JIRA_API_TOKEN: 'a-token', JIRA_EMAIL: 'someone@example.com' },
    files: { [SPEC_PATH]: SPEC_WITH_KEY },
    ...options,
    routes: { ...buildRoutes(), ...options.routes },
  });
}

/** Reads the JQL of a search request body. */
export function readBodyJql(body: unknown): string | undefined {
  return typeof body === 'object' && body !== null && 'jql' in body && typeof body.jql === 'string'
    ? body.jql
    : undefined;
}

/** Reads the JQL of the first search that the run issued. */
export function readJql(harness: ReturnType<typeof createRunHarness>): string | undefined {
  return readBodyJql(harness.calls.find(({ path }) => path.startsWith('/rest/api/3/search/jql'))?.body);
}

/** Runs `issue list` through the whole command line, so that dispatch is exercised alongside it. */
export async function runSubcommand(harness: ReturnType<typeof createRunHarness>, args: string[]): Promise<number> {
  return await run(['issue', 'list', ...args], harness.effects);
}

// region | Helpers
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
// endregion | Helpers
