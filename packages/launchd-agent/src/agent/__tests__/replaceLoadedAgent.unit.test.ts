import { setTimeout } from 'node:timers/promises';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { runLaunchctl } from '../../launchctl/runLaunchctl.ts';
import { buildLaunchctlRun } from '../../test-utils/buildLaunchctlRun.ts';
import { createLaunchdFake } from '../../test-utils/createLaunchdFake.ts';
import { replaceLoadedAgent } from '../replaceLoadedAgent.ts';

vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn(() => Promise.resolve()) }));
vi.mock('../../launchctl/runLaunchctl.ts', () => ({ runLaunchctl: vi.fn() }));

const label = 'dev.example.agent';
const plistPath = '/plists/agent.plist';

describe(replaceLoadedAgent, () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('bootstraps only once launchd has dropped the previous instance', async () => {
    let lingeringPrints = 3;
    vi.mocked(runLaunchctl).mockImplementation(([subcommand]) => {
      if (subcommand !== 'print') return Promise.resolve(buildLaunchctlRun(0));
      // Each poll stops at the first domain that still holds the agent, so only the last one prints both domains.
      return Promise.resolve(lingeringPrints-- > 0 ? buildLaunchctlRun(0, 'state = running') : buildLaunchctlRun(113));
    });

    await replaceLoadedAgent(label, plistPath, 'gui');

    const subcommands = vi.mocked(runLaunchctl).mock.calls.map(([args]) => args[0]);
    expect(subcommands).toStrictEqual(['bootout', 'bootout', 'print', 'print', 'print', 'print', 'print', 'bootstrap']);
    expect(setTimeout).toHaveBeenCalledTimes(3);
    expect(vi.mocked(runLaunchctl).mock.lastCall?.[0].at(-1)).toBe(plistPath);
  });

  it.each([
    [[], 'user'],
    [['gui'], 'user'],
    [['user'], 'gui'],
    [['gui', 'user'], 'gui'],
  ] as const)('moves an agent held in %j into the %s domain alone', async (held, domain) => {
    const launchd = createLaunchdFake(held);
    vi.mocked(runLaunchctl).mockImplementation(launchd.run);

    await replaceLoadedAgent(label, plistPath, domain);

    expect([...launchd.domains]).toStrictEqual([domain]);
    expect(launchd.calls.at(-1)).toStrictEqual([
      'bootstrap',
      expect.stringMatching(new RegExp(String.raw`^${domain}/\d*$`)),
      plistPath,
    ]);
  });

  it('rejects without bootstrapping, naming the domain, when launchd keeps holding the agent', async () => {
    vi.mocked(runLaunchctl).mockImplementation(([subcommand, target]) =>
      Promise.resolve(buildLaunchctlRun(subcommand === 'print' && target?.startsWith('user/') ? 0 : 113)),
    );

    await expect(replaceLoadedAgent(label, plistPath, 'gui')).rejects.toThrow('in the user domain 10s after bootout');
    expect(vi.mocked(runLaunchctl).mock.calls.some(([args]) => args[0] === 'bootstrap')).toBe(false);
  });

  it("reports launchctl's diagnosis when the bootstrap fails", async () => {
    vi.mocked(runLaunchctl).mockImplementation(([subcommand]) =>
      Promise.resolve(
        subcommand === 'bootstrap'
          ? buildLaunchctlRun(5, 'Bootstrap failed: 5: Input/output error\n')
          : buildLaunchctlRun(113),
      ),
    );

    await expect(replaceLoadedAgent(label, plistPath, 'gui')).rejects.toThrow(
      'launchctl bootstrap failed: Bootstrap failed: 5: Input/output error',
    );
  });
});
