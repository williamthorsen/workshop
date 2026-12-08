import type { ReconciliationPlan } from '@williamthorsen/toolbelt.atlassian/candidate';
import { describe, expect, it } from 'vitest';

import { type PlanRenderOptions, renderPlan } from '../renderPlan.ts';
import { buildProjectConfiguration, buildStatus } from '../test-utils/projectConfiguration.ts';

const CONFIGURATION = buildProjectConfiguration();
const PROJECT_KEY = 'PROJ';

describe(renderPlan, () => {
  it('leads with the project, board, and workflow against which the plan was built', () => {
    const rendered = renderTestPlan();

    expect(rendered).toContain('project   PROJ (id 10000), board 1');
    expect(rendered).toContain('workflow  PROJ: Software Simplified Workflow');
  });

  it('starts the text of every line in one column, the unmanaged line included', () => {
    const rendered = renderTestPlan({
      entries: {
        creations: [{ category: 'IN_PROGRESS', name: 'Waiting', statusReference: 'ref-waiting' }],
        featureToggles: [{ feature: 'jsw.agility.backlog', from: 'DISABLED', to: 'ENABLED' }],
        lockedFeatures: [{ feature: 'jsw.agility.goals', from: 'DISABLED', to: 'ENABLED' }],
        statusUpdates: [
          {
            category: 'TODO',
            description: '',
            from: 'To Do',
            fromCategory: 'TODO',
            id: 'id-1',
            statusReference: 'ref-1',
            to: 'Todo',
          },
        ],
        transitionRenames: [{ from: 'To Do', id: '10', to: 'Todo' }],
        unmanaged: [buildStatus({ name: 'Legacy' })],
      },
      seedBacklog: 'To Do',
    });
    const lines = rendered.split('\n');
    const columns = new Set(lines.map((line) => /^\S+ +/.exec(line)?.[0].length));

    expect(lines).toHaveLength(10);
    expect([...columns]).toStrictEqual([expect.any(Number)]);
  });

  it('reports a project that already matches the spec', () => {
    expect(renderTestPlan()).toContain('no changes: The project already matches the spec');
  });

  it('names only the half of a status update that changes', () => {
    const renamed = renderTestPlan({
      entries: {
        statusUpdates: [
          {
            category: 'TODO',
            description: '',
            from: 'To Do',
            fromCategory: 'TODO',
            id: 'id-1',
            statusReference: 'ref-1',
            to: 'Todo',
          },
        ],
      },
    });

    expect(renamed).toContain("update    status id-1: 'To Do' → 'Todo'");
    expect(renamed).not.toContain('TODO → TODO');
  });

  it('reports a recategorized status', () => {
    const rendered = renderTestPlan({
      entries: {
        statusUpdates: [
          {
            category: 'DONE',
            description: '',
            from: 'Done',
            fromCategory: 'TODO',
            id: 'id-3',
            statusReference: 'ref-3',
            to: 'Done',
          },
        ],
      },
    });

    expect(rendered).toContain('update    status id-3: TODO → DONE');
  });

  it('reports the transition that a created status is reached through', () => {
    const rendered = renderTestPlan({
      entries: {
        creations: [{ category: 'IN_PROGRESS', name: 'Waiting', statusReference: 'ref-waiting' }],
      },
    });

    expect(rendered).toContain("create    status 'Waiting' (IN_PROGRESS)");
    expect(rendered).toContain("create    transition GLOBAL → 'Waiting'");
  });

  it('reports a renamed transition and a board-feature toggle', () => {
    const rendered = renderTestPlan({
      entries: {
        featureToggles: [{ feature: 'jsw.agility.backlog', from: 'DISABLED', to: 'ENABLED' }],
        transitionRenames: [{ from: 'To Do', id: '10', to: 'Todo' }],
      },
    });

    expect(rendered).toContain("rename    transition 10: 'To Do' → 'Todo'");
    expect(rendered).toContain('toggle    jsw.agility.backlog: DISABLED → ENABLED');
  });

  it('reports a feature missing from the board as absent', () => {
    const rendered = renderTestPlan({
      entries: {
        featureToggles: [{ feature: 'jsw.agility.backlog', from: undefined, to: 'ENABLED' }],
      },
    });

    expect(rendered).toContain('toggle    jsw.agility.backlog: absent → ENABLED');
  });

  it('reports an unmanaged status without counting it as a change', () => {
    const rendered = renderTestPlan({ entries: { unmanaged: [buildStatus({ name: 'Blocked' })] } });

    expect(rendered).toContain("unmanaged status 'Blocked' is not in the spec and will not be touched");
    expect(rendered).toContain('no changes: The project already matches the spec');
  });

  it('reports a feature locked by Jira as unsettable rather than as a change', () => {
    const rendered = renderTestPlan({
      entries: {
        lockedFeatures: [{ feature: 'jsw.agility.goals', from: 'DISABLED', to: 'ENABLED' }],
      },
    });

    expect(rendered).toContain(
      'locked    jsw.agility.goals is DISABLED and Jira has locked it; ENABLED cannot be set here',
    );
  });

  it('does not report a project as matching the spec when the only difference is locked', () => {
    const rendered = renderTestPlan({
      entries: {
        lockedFeatures: [{ feature: 'jsw.agility.goals', from: 'DISABLED', to: 'ENABLED' }],
      },
    });

    expect(rendered).toContain('no changes to make: Every remaining difference is locked by Jira');
    expect(rendered).not.toContain('the project already matches the spec');
  });

  it('reports the backlog seed for which the run was asked', () => {
    const rendered = renderTestPlan({ seedBacklog: 'To Do' });

    expect(rendered).toContain("seed      move every 'To Do' work item off the board");
  });

  it('does not report a matching project as having nothing to do when a seed was asked for', () => {
    const rendered = renderTestPlan({ seedBacklog: 'To Do' });

    expect(rendered).not.toContain('no changes');
  });

  it('does not report a locked-only difference as having nothing to do when a seed was asked for', () => {
    const rendered = renderTestPlan({
      entries: { lockedFeatures: [{ feature: 'jsw.agility.goals', from: 'DISABLED', to: 'ENABLED' }] },
      seedBacklog: 'To Do',
    });

    expect(rendered).not.toContain('no changes');
  });
});

// region | Helpers

/** Builds an empty plan, with the entries that a test needs. */
function buildPlan(overrides: Partial<ReconciliationPlan> = {}): ReconciliationPlan {
  return {
    creations: [],
    featureToggles: [],
    lockedFeatures: [],
    statusUpdates: [],
    transitionRenames: [],
    unmanaged: [],
    ...overrides,
  };
}

/** Renders a plan of the given entries against the shared configuration and project key. */
function renderTestPlan({
  entries = {},
  ...options
}: { entries?: Partial<ReconciliationPlan> } & Omit<PlanRenderOptions, 'projectKey'> = {}): string {
  return renderPlan(buildPlan(entries), CONFIGURATION, { projectKey: PROJECT_KEY, ...options });
}

// endregion | Helpers
