import { describe, expect, it } from 'vitest';

import type { UserConfigResult } from '../../config/readUserConfig.ts';
import { AGENT_LABEL } from '../../expiry-check/buildAgentSpec.ts';
import type { SecretRecord } from '../../onepassword/createOnePasswordStore.ts';
import { run } from '../run.ts';
import {
  createHarness,
  HARNESS_AGENT_PROGRAM,
  HARNESS_CONFIG_PATH,
  HARNESS_HOME,
  HARNESS_NOW,
  type HarnessOptions,
} from '../test-utils/createHarness.ts';

const ONEPASSWORD_CONFIG: UserConfigResult = {
  ok: true,
  config: { backend: '1password', leadDays: 14, vault: 'work' },
  path: HARNESS_CONFIG_PATH,
};

const PLIST_PATH = `${HARNESS_HOME}/Library/LaunchAgents/${AGENT_LABEL}.plist`;

const INSTALLED_PROGRAM = [HARNESS_AGENT_PROGRAM.program.path, 'expiry-check', 'run'];

/** Secrets at 14, 7, and 5 days left and one expired a day ago, relative to `HARNESS_NOW`, and one without expiry. */
const RECORDS: SecretRecord[] = [
  { consumers: [], metadata: { expiresOn: '2027-01-24' }, title: 'at-lead' },
  { consumers: [], metadata: { expiresOn: '2027-01-17' }, title: 'at-seven' },
  { consumers: [], metadata: { expiresOn: '2027-01-15' }, title: 'between' },
  { consumers: [], metadata: { expiresOn: '2027-01-09' }, title: 'expired' },
  { consumers: [], metadata: {}, title: 'no-expiry' },
];

const DAY = 24 * 60 * 60 * 1000;

describe('expiry-check run', () => {
  it('posts one notice that names the secrets due today, and records the check', async () => {
    const harness = createOnePasswordHarness({ vaultRecords: RECORDS });

    const result = await run(['expiry-check', 'run'], harness.effects);

    expect(result).toStrictEqual({ exitCode: 0, stderr: '', stdout: 'posted: thor-secret: 3 secrets expire soon\n' });
    expect(harness.state.notices).toStrictEqual([
      { body: 'expired (expired), at-seven (7d), at-lead (14d)', title: 'thor-secret: 3 secrets expire soon' },
    ]);
    expect(harness.state.checkWrites).toStrictEqual([HARNESS_NOW]);
  });

  it('posts nothing when no secret is due, and still records the check', async () => {
    const harness = createOnePasswordHarness({ vaultRecords: RECORDS.filter(({ title }) => title === 'between') });

    const result = await run(['expiry-check', 'run'], harness.effects);

    expect(result).toStrictEqual({ exitCode: 0, stderr: '', stdout: 'no secret is due a warning today\n' });
    expect(harness.state.notices).toStrictEqual([]);
    expect(harness.state.checkWrites).toStrictEqual([HARNESS_NOW]);
  });

  it('prints the notice under --dry-run, and neither posts nor records', async () => {
    const harness = createOnePasswordHarness({ vaultRecords: RECORDS });

    const result = await run(['expiry-check', 'run', '--dry-run'], harness.effects);

    expect(result.stdout).toBe(
      'would post: thor-secret: 3 secrets expire soon\n  expired (expired), at-seven (7d), at-lead (14d)\n',
    );
    expect(harness.state.notices).toStrictEqual([]);
    expect(harness.state.checkWrites).toStrictEqual([]);
  });

  it('posts a failure notice when 1Password rejects the token, exits 3, and records nothing', async () => {
    const harness = createOnePasswordHarness({ failure: '1Password rejected the service account token.' });

    const result = await run(['expiry-check', 'run'], harness.effects);

    expect(result.exitCode).toBe(3);
    expect(result.stderr).toBe('thor-secret: 1Password rejected the service account token.\n');
    expect(harness.state.notices).toStrictEqual([
      {
        body: '1Password rejected the service account token. Run thor-secret expiry-check status.',
        title: 'thor-secret: expiry check failed',
      },
    ]);
    expect(harness.state.checkWrites).toStrictEqual([]);
  });

  it('posts a failure notice for a config on the keychain backend, and exits 2', async () => {
    const harness = createHarness();

    const result = await run(['expiry-check', 'run'], harness.effects);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('The expiry check requires the 1password backend.');
    expect(harness.state.notices.map(({ title }) => title)).toStrictEqual(['thor-secret: expiry check failed']);
  });

  it('reports a notice that cannot be posted as an error, and records nothing', async () => {
    const harness = createOnePasswordHarness({ notifyFailure: 'osascript failed', vaultRecords: RECORDS });

    const result = await run(['expiry-check', 'run'], harness.effects);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('thor-secret: expiry-check run: osascript failed');
    expect(harness.state.checkWrites).toStrictEqual([]);
  });
});

describe('expiry-check install', () => {
  it('installs the agent on the located program and reports it', async () => {
    const harness = createOnePasswordHarness();

    const result = await run(['expiry-check', 'install'], harness.effects);

    expect(result).toStrictEqual({
      exitCode: 0,
      stderr: '',
      stdout: `installed ${AGENT_LABEL}: runs at load and daily at 09:00\n`,
    });
    expect(harness.state.installedSpecs.map(({ programArguments }) => programArguments)).toStrictEqual([
      INSTALLED_PROGRAM,
    ]);
  });

  it('reports an agent that is already current', async () => {
    const harness = createOnePasswordHarness({ installedProgram: INSTALLED_PROGRAM });

    const result = await run(['expiry-check', 'install'], harness.effects);

    expect(result.stdout).toBe(`${AGENT_LABEL} is already installed and current\n`);
  });

  it('warns that a script path can move', async () => {
    const harness = createOnePasswordHarness({
      agentProgram: { ...HARNESS_AGENT_PROGRAM, program: { kind: 'script', path: '/repo/bin/thor-secret.js' } },
    });

    const result = await run(['expiry-check', 'install'], harness.effects);

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toContain('the agent runs /repo/bin/thor-secret.js');
  });

  it('refuses the keychain backend without installing', async () => {
    const harness = createHarness();

    const result = await run(['expiry-check', 'install'], harness.effects);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('The expiry check requires the 1password backend.');
    expect(harness.state.installedSpecs).toStrictEqual([]);
  });
});

describe('expiry-check uninstall', () => {
  it('removes an installed agent', async () => {
    const harness = createOnePasswordHarness({ installedProgram: INSTALLED_PROGRAM });

    const result = await run(['expiry-check', 'uninstall'], harness.effects);

    expect(result).toStrictEqual({ exitCode: 0, stderr: '', stdout: `removed ${AGENT_LABEL}\n` });
    expect(harness.state.uninstalledLabels).toStrictEqual([AGENT_LABEL]);
  });

  it('reports an agent that is not installed', async () => {
    const harness = createOnePasswordHarness();

    const result = await run(['expiry-check', 'uninstall'], harness.effects);

    expect(result).toStrictEqual({ exitCode: 0, stderr: '', stdout: `${AGENT_LABEL} is not installed\n` });
  });
});

describe('expiry-check status', () => {
  it('reports a healthy check and exits 0', async () => {
    const harness = createOnePasswordHarness({
      agentState: { domain: 'gui', lastExitCode: 0, loaded: true, pid: undefined },
      existingFiles: [HARNESS_AGENT_PROGRAM.program.path],
      installedProgram: INSTALLED_PROGRAM,
      lastCompleted: new Date(HARNESS_NOW.getTime() - DAY),
    });

    const result = await run(['expiry-check', 'status', '--json'], harness.effects);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toStrictEqual({
      healthy: true,
      installed: true,
      label: AGENT_LABEL,
      lastCompletedAt: new Date(HARNESS_NOW.getTime() - DAY).toISOString().replace(/\.\d{3}Z$/, 'Z'),
      lastExitCode: 0,
      leadDays: 14,
      loaded: true,
      logDir: `${HARNESS_HOME}/Library/Logs/thor-secret`,
      plistPath: PLIST_PATH,
      program: { kind: 'shim', paths: [{ exists: true, path: HARNESS_AGENT_PROGRAM.program.path }] },
      stale: false,
    });
  });

  it('reports a missing program and exits 1', async () => {
    const harness = createOnePasswordHarness({ installedProgram: INSTALLED_PROGRAM, lastCompleted: HARNESS_NOW });

    const result = await run(['expiry-check', 'status'], harness.effects);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain(`program      ${HARNESS_AGENT_PROGRAM.program.path} (missing)`);
    expect(result.stdout).toContain('A program of the agent is missing; run thor-secret expiry-check install.');
  });

  it('reports a stale check and exits 1', async () => {
    const harness = createOnePasswordHarness({
      existingFiles: [HARNESS_AGENT_PROGRAM.program.path],
      installedProgram: INSTALLED_PROGRAM,
      lastCompleted: new Date(HARNESS_NOW.getTime() - 3 * DAY),
    });

    const result = await run(['expiry-check', 'status'], harness.effects);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toMatch(/last check {3}\S+ \(stale\)/);
  });

  it('reports an agent that is not installed and exits 1', async () => {
    const harness = createOnePasswordHarness();

    const result = await run(['expiry-check', 'status'], harness.effects);

    expect(result).toStrictEqual({
      exitCode: 1,
      stderr: '',
      stdout: `${AGENT_LABEL} is not installed; run thor-secret expiry-check install\n`,
    });
  });
});

describe('list with the expiry check installed', () => {
  it('warns on stderr when the check is stale, keeping the output and the exit code', async () => {
    const harness = createOnePasswordHarness({ installedProgram: INSTALLED_PROGRAM, vaultRecords: RECORDS });

    const result = await run(['list', '--json'], harness.effects);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toHaveProperty('secrets');
    expect(result.stderr).toBe(
      'thor-secret: the expiry check last completed never; run thor-secret expiry-check status\n',
    );
  });

  it('does not warn when the check is current', async () => {
    const harness = createOnePasswordHarness({ installedProgram: INSTALLED_PROGRAM, lastCompleted: HARNESS_NOW });

    expect((await run(['list'], harness.effects)).stderr).toBe('');
  });

  it('does not warn when the check is not installed', async () => {
    const harness = createOnePasswordHarness();

    expect((await run(['list'], harness.effects)).stderr).toBe('');
  });
});

// region | Helpers

/** Creates a harness whose config selects the 1password backend. */
function createOnePasswordHarness(options: HarnessOptions = {}): ReturnType<typeof createHarness> {
  return createHarness({ config: ONEPASSWORD_CONFIG, ...options });
}

// endregion | Helpers
