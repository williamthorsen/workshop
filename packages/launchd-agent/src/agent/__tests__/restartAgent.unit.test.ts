import { describe, expect, it, vi } from 'vitest';

import { runLaunchctl } from '../../launchctl/runLaunchctl.ts';
import { buildLaunchctlRun } from '../../test-utils/buildLaunchctlRun.ts';
import { createLaunchdFake } from '../../test-utils/createLaunchdFake.ts';
import { restartAgent } from '../restartAgent.ts';

vi.mock('../../launchctl/runLaunchctl.ts', () => ({ runLaunchctl: vi.fn() }));

describe(restartAgent, () => {
  it('kills and restarts the agent through kickstart', async () => {
    vi.mocked(runLaunchctl).mockResolvedValue(buildLaunchctlRun(0));

    await restartAgent('dev.example.agent');

    expect(vi.mocked(runLaunchctl).mock.lastCall?.[0]).toStrictEqual([
      'kickstart',
      '-k',
      expect.stringMatching(/^gui\/\d*\/dev\.example\.agent$/),
    ]);
  });

  it('kickstarts an agent in the user domain there', async () => {
    const launchd = createLaunchdFake(['user']);
    vi.mocked(runLaunchctl).mockImplementation(launchd.run);

    await restartAgent('dev.example.agent');

    expect(launchd.calls.at(-1)).toStrictEqual([
      'kickstart',
      '-k',
      expect.stringMatching(/^user\/\d*\/dev\.example\.agent$/),
    ]);
  });

  it('rejects without a kickstart when neither domain holds the agent', async () => {
    const launchd = createLaunchdFake();
    vi.mocked(runLaunchctl).mockImplementation(launchd.run);

    await expect(restartAgent('dev.example.agent')).rejects.toThrow('launchd does not hold it');
    expect(launchd.calls.map(([subcommand]) => subcommand)).not.toContain('kickstart');
  });

  it("rejects with launchctl's diagnosis when kickstart is refused", async () => {
    vi.mocked(runLaunchctl).mockImplementation(([subcommand]) =>
      Promise.resolve(subcommand === 'kickstart' ? buildLaunchctlRun(5, 'Input/output error\n') : buildLaunchctlRun(0)),
    );

    await expect(restartAgent('dev.example.agent')).rejects.toThrow('launchctl kickstart failed: Input/output error');
  });
});
