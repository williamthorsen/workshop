import { describe, expect, it } from 'vitest';

import type { ConsumerCliResult, RunConsumerCli } from '../runConsumerCli.ts';
import { takeEffect } from '../takeEffect.ts';

const WEB = 'vercel:team/web/TOKEN';
const WEB_OTHER = 'vercel:team/web/OTHER_TOKEN';
const API = 'vercel:team/api/TOKEN';
const GITHUB = 'github:owner/repo/TOKEN';

describe(takeEffect, () => {
  it('redeploys each Vercel project once, however many of its variables were pushed', async () => {
    const vercel = createFakeVercel();

    const outcomes = await takeEffect([WEB, WEB_OTHER, API], { runCli: vercel.runCli, sleep: noWait });

    expect(outcomes).toStrictEqual([
      { project: 'team/web', status: 'serving', url: 'https://web-new.vercel.app' },
      { project: 'team/api', status: 'serving', url: 'https://api-new.vercel.app' },
    ]);
    expect(vercel.redeploys).toStrictEqual(['https://web-old.vercel.app', 'https://api-old.vercel.app']);
  });

  it('passes the team as the scope and gives the redeploy a timeout', async () => {
    const vercel = createFakeVercel();

    await takeEffect([WEB], { runCli: vercel.runCli, sleep: noWait });

    const redeploy = vercel.calls.find(({ args }) => args[0] === 'redeploy');
    expect(redeploy?.args).toStrictEqual(['redeploy', 'https://web-old.vercel.app', '--scope', 'team']);
    expect(redeploy?.options?.timeoutMilliseconds).toBeGreaterThan(0);
  });

  it('takes no step for a GitHub consumer', async () => {
    const vercel = createFakeVercel();

    await expect(takeEffect([GITHUB], { runCli: vercel.runCli, sleep: noWait })).resolves.toStrictEqual([]);
    expect(vercel.calls).toStrictEqual([]);
  });

  it('waits until production serves the redeployed deployment', async () => {
    const vercel = createFakeVercel({ servingAfterReads: 3 });
    const waits: number[] = [];

    const outcomes = await takeEffect([WEB], {
      runCli: vercel.runCli,
      sleep: (ms) => Promise.resolve(void waits.push(ms)),
    });

    expect(outcomes).toMatchObject([{ status: 'serving' }]);
    expect(waits).toStrictEqual([1000, 2000]);
  });

  it('reports a project under a rollback as not serving, and goes on to the next project', async () => {
    const vercel = createFakeVercel({ rolledBack: ['web'] });

    const outcomes = await takeEffect([WEB, API], { runCli: vercel.runCli, sleep: noWait });

    expect(outcomes).toMatchObject([
      { project: 'team/web', status: 'not-serving', url: 'https://web-new.vercel.app' },
      { project: 'team/api', status: 'serving' },
    ]);
  });

  it('reports a project without a ready production deployment, redeploying nothing', async () => {
    const vercel = createFakeVercel({ noProduction: ['web'] });

    const outcomes = await takeEffect([WEB], { runCli: vercel.runCli, sleep: noWait });

    expect(outcomes).toStrictEqual([
      {
        detail: 'the project does not have a ready production deployment',
        project: 'team/web',
        status: 'failed',
        step: 'find-production',
      },
    ]);
    expect(vercel.redeploys).toStrictEqual([]);
  });

  it('reports a failed redeploy by the last line of its stderr', async () => {
    const vercel = createFakeVercel({ redeployFailure: 'Error: Build failed' });

    const outcomes = await takeEffect([WEB], { runCli: vercel.runCli, sleep: noWait });

    expect(outcomes).toStrictEqual([
      { detail: 'Error: Build failed', project: 'team/web', status: 'failed', step: 'redeploy' },
    ]);
  });

  it('reports a vercel that is not installed', async () => {
    const runCli: RunConsumerCli = () => ({ kind: 'missing' });

    const outcomes = await takeEffect([WEB], { runCli, sleep: noWait });

    expect(outcomes).toMatchObject([{ detail: 'vercel is not on PATH; install the Vercel CLI', status: 'failed' }]);
  });
});

// region | Helpers

/** Builds a scripted `vercel` whose project reads and redeploys follow the options. */
function createFakeVercel({
  noProduction = [],
  redeployFailure,
  rolledBack = [],
  servingAfterReads = 1,
}: {
  noProduction?: string[];
  redeployFailure?: string;
  rolledBack?: string[];
  servingAfterReads?: number;
} = {}) {
  const calls: Array<{ args: readonly string[]; options: { timeoutMilliseconds?: number } | undefined }> = [];
  const redeploys: string[] = [];
  const readsAfterRedeploy = new Map<string, number>();

  const runCli: RunConsumerCli = (_program, args, options) => {
    calls.push({ args, options });
    if (args[0] === 'api') {
      const project = decodeURIComponent(String(args[1]).replace('/v9/projects/', ''));
      if (noProduction.includes(project)) return ran({ targets: {} });

      const reads = readsAfterRedeploy.get(project);
      if (reads !== undefined) readsAfterRedeploy.set(project, reads + 1);
      const isNew = reads !== undefined && reads + 1 >= servingAfterReads && !rolledBack.includes(project);
      return ran({
        targets: { production: { readyState: 'READY', url: `${project}-${isNew ? 'new' : 'old'}.vercel.app` } },
      });
    }
    if (args[0] === 'redeploy') {
      if (redeployFailure !== undefined)
        return { kind: 'ran', status: 1, stderr: `Building\n${redeployFailure}\n`, stdout: '' };
      const url = String(args[1]);
      redeploys.push(url);
      const project = url.replace('https://', '').replace('-old.vercel.app', '');
      readsAfterRedeploy.set(project, 0);
      return {
        kind: 'ran',
        status: 0,
        stderr: '',
        stdout: `Inspect: https://vercel.com/x\nhttps://${project}-new.vercel.app\n`,
      };
    }

    throw new Error(`unexpected vercel ${args.join(' ')}`);
  };

  return { calls, redeploys, runCli };
}

/** Resolves at once, in place of a wait. */
async function noWait(): Promise<void> {}

/** Builds a run that exited 0 and printed the JSON of `data`. */
function ran(data: unknown): ConsumerCliResult {
  return { kind: 'ran', status: 0, stderr: '', stdout: JSON.stringify(data) };
}

// endregion | Helpers
