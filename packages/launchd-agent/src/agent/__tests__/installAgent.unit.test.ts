import type { Stats } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resolveHomebrewBin } from '../../homebrew/resolveHomebrewBin.ts';
import type { AgentCalendarTime } from '../../plist/calendar-times.ts';
import { type AgentSpec, renderPlist } from '../../plist/renderPlist.ts';
import type { AgentDomain } from '../agent-targets.ts';
import { installAgent } from '../installAgent.ts';
import { readDomainState } from '../readAgentState.ts';
import { replaceLoadedAgent } from '../replaceLoadedAgent.ts';

const { homeDir } = vi.hoisted(() => ({ homeDir: { path: '' } }));

vi.mock('node:os', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:os')>()),
  homedir: () => homeDir.path,
}));
vi.mock('../../homebrew/resolveHomebrewBin.ts', () => ({ resolveHomebrewBin: vi.fn() }));
vi.mock('../readAgentState.ts', () => ({ readDomainState: vi.fn() }));
vi.mock('../replaceLoadedAgent.ts', () => ({ replaceLoadedAgent: vi.fn() }));

const HOMEBREW_BIN = '/opt/homebrew/bin';

describe(installAgent, () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    homeDir.path = await mkdtemp(path.join(tmpdir(), 'launchd-agent-'));
    vi.mocked(resolveHomebrewBin).mockResolvedValue(HOMEBREW_BIN);
    holdIn();
  });

  afterEach(async () => {
    await rm(homeDir.path, { force: true, recursive: true });
  });

  it('writes the plist to LaunchAgents, replaces the loaded agent with it, and reports a change', async () => {
    const spec = buildSpec();

    const { changed, plistPath } = await installAgent(spec);

    expect(changed).toBe(true);
    expect(plistPath).toBe(findTestPlistPath());
    await expect(readFile(plistPath, 'utf8')).resolves.toContain('/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin');
    expect(replaceLoadedAgent).toHaveBeenCalledWith(spec.label, plistPath, 'gui');
  });

  it('creates the log directory', async () => {
    const spec = buildSpec();

    await installAgent(spec);

    await expect(stat(spec.logDir)).resolves.toSatisfy((stats: Stats) => stats.isDirectory());
  });

  it('leaves a loaded agent whose plist matches untouched and reports no change', async () => {
    const spec = buildSpec();
    const plistPath = await writeExistingPlist(renderPlist(spec, { homebrewBin: HOMEBREW_BIN }));
    holdIn('gui');

    await expect(installAgent(spec)).resolves.toStrictEqual({ changed: false, plistPath });

    expect(replaceLoadedAgent).not.toHaveBeenCalled();
    await expect(stat(plistPath)).resolves.toSatisfy((stats: Stats) => stats.mtimeMs === 0);
  });

  it('loads an agent whose plist matches but that launchd does not hold, without rewriting the plist', async () => {
    const spec = buildSpec();
    const plistPath = await writeExistingPlist(renderPlist(spec, { homebrewBin: HOMEBREW_BIN }));

    await expect(installAgent(spec)).resolves.toStrictEqual({ changed: true, plistPath });

    expect(replaceLoadedAgent).toHaveBeenCalledWith(spec.label, plistPath, 'gui');
    await expect(stat(plistPath)).resolves.toSatisfy((stats: Stats) => stats.mtimeMs === 0);
  });

  it('rewrites and replaces a loaded agent whose plist differs', async () => {
    const spec = buildSpec();
    const plistPath = await writeExistingPlist(renderPlist(spec, { homebrewBin: '/usr/local/bin' }));
    holdIn('gui');

    await expect(installAgent(spec)).resolves.toStrictEqual({ changed: true, plistPath });

    await expect(readFile(plistPath, 'utf8')).resolves.toBe(renderPlist(spec, { homebrewBin: HOMEBREW_BIN }));
    expect(replaceLoadedAgent).toHaveBeenCalledWith(spec.label, plistPath, 'gui');
    expect(readDomainState).not.toHaveBeenCalled();
  });

  it('writes a user spec confined to the Background session type and loads it into the user domain', async () => {
    const spec = buildSpec({ domain: 'user' });

    const { plistPath } = await installAgent(spec);

    await expect(readFile(plistPath, 'utf8')).resolves.toContain(
      '<key>LimitLoadToSessionType</key>\n  <string>Background</string>',
    );
    expect(replaceLoadedAgent).toHaveBeenCalledWith(spec.label, plistPath, 'user');
  });

  it.each([
    ['gui', ['user']],
    ['user', ['gui']],
    ['gui', ['gui', 'user']],
  ] as const)(
    'moves a %s agent whose plist matches but that %j holds, without rewriting the plist',
    async (domain, held) => {
      const spec = buildSpec({ domain });
      const plistPath = await writeExistingPlist(renderPlist(spec, { homebrewBin: HOMEBREW_BIN }));
      holdIn(...held);

      await expect(installAgent(spec)).resolves.toStrictEqual({ changed: true, plistPath });

      expect(replaceLoadedAgent).toHaveBeenCalledWith(spec.label, plistPath, domain);
      await expect(stat(plistPath)).resolves.toSatisfy((stats: Stats) => stats.mtimeMs === 0);
    },
  );

  it('leaves a user agent whose plist matches and that only the user domain holds untouched', async () => {
    const spec = buildSpec({ domain: 'user' });
    const plistPath = await writeExistingPlist(renderPlist(spec, { homebrewBin: HOMEBREW_BIN }));
    holdIn('user');

    await expect(installAgent(spec)).resolves.toStrictEqual({ changed: false, plistPath });
    expect(replaceLoadedAgent).not.toHaveBeenCalled();
  });

  it('removes a written plist when the replacement fails, so that the next install retries it', async () => {
    const spec = buildSpec();
    await writeExistingPlist(renderPlist(spec, { homebrewBin: '/usr/local/bin' }));
    holdIn('gui');
    vi.mocked(replaceLoadedAgent).mockRejectedValueOnce(new Error('launchd still held dev.example.agent'));

    await expect(installAgent(spec)).rejects.toThrow('launchd still held');
    await expect(stat(findTestPlistPath())).rejects.toThrow('ENOENT');

    await expect(installAgent(spec)).resolves.toStrictEqual({ changed: true, plistPath: findTestPlistPath() });
    expect(replaceLoadedAgent).toHaveBeenCalledTimes(2);
  });

  it('keeps a matching plist when loading the agent fails', async () => {
    const spec = buildSpec();
    const plistPath = await writeExistingPlist(renderPlist(spec, { homebrewBin: HOMEBREW_BIN }));
    vi.mocked(replaceLoadedAgent).mockRejectedValueOnce(new Error('launchctl bootstrap failed'));

    await expect(installAgent(spec)).rejects.toThrow('launchctl bootstrap failed');
    await expect(stat(plistPath)).resolves.toSatisfy((stats: Stats) => stats.mtimeMs === 0);
  });

  it.each(['', 'dev/example'])('rejects the label %j without writing or loading anything', async (label) => {
    await expect(installAgent(buildSpec({ label }))).rejects.toThrow('Invalid agent label');
    expect(replaceLoadedAgent).not.toHaveBeenCalled();
    await expect(stat(path.join(homeDir.path, 'Library/LaunchAgents'))).rejects.toThrow('ENOENT');
  });

  it.each([[[]], [['bin/example.js']]])(
    'rejects the program arguments %j without writing or loading anything',
    async (programArguments) => {
      await expect(installAgent(buildSpec({ programArguments }))).rejects.toThrow('Invalid program');
      expect(replaceLoadedAgent).not.toHaveBeenCalled();
    },
  );

  it.each<[string, string, AgentCalendarTime | readonly AgentCalendarTime[]]>([
    ['`minute` is 60', '`minute` is 60', { minute: 60 }],
    ['`hour` is 24', '`hour` is 24', { hour: 24 }],
    ['`day` is 0', '`day` is 0', { day: 0 }],
    ['`day` is 32', '`day` is 32', { day: 32 }],
    ['`weekday` is 8', '`weekday` is 8', { weekday: 8 }],
    ['`month` is 13', '`month` is 13', { month: 13 }],
    ['`minute` is -1', '`minute` is -1', { minute: -1 }],
    ['`hour` is 2.5', '`hour` is 2.5', { hour: 2.5 }],
    ['`month` is 0', '`month` is 0', [{ hour: 3 }, { month: 0 }]],
    ['names no time', 'at least one time', []],
  ])('rejects a calendar trigger without writing or loading anything: %s', async (_title, message, times) => {
    const spec = buildSpec({ trigger: { startCalendarInterval: times } });

    await expect(installAgent(spec)).rejects.toThrow(message);
    expect(replaceLoadedAgent).not.toHaveBeenCalled();
    await expect(stat(spec.logDir)).rejects.toThrow('ENOENT');
    await expect(stat(path.join(homeDir.path, 'Library/LaunchAgents'))).rejects.toThrow('ENOENT');
  });

  it('accepts calendar fields at the bounds of their ranges', async () => {
    const times = [
      { day: 1, hour: 0, minute: 0, month: 1, weekday: 0 },
      { day: 31, hour: 23, minute: 59, month: 12, weekday: 7 },
    ];

    await expect(installAgent(buildSpec({ trigger: { startCalendarInterval: times } }))).resolves.toMatchObject({
      changed: true,
    });
  });
});

// region | Helpers

/** Builds a spec whose log directory lies under the temporary home. */
function buildSpec(overrides: Partial<AgentSpec> = {}): AgentSpec {
  return {
    label: 'dev.example.agent',
    logDir: path.join(homeDir.path, 'Library/Logs/example'),
    programArguments: ['/usr/local/bin/node', '/repos/example/bin/example.js'],
    trigger: { keepAlive: true },
    ...overrides,
  };
}

/** Returns where `installAgent` writes the default spec's plist under the temporary home. */
function findTestPlistPath(): string {
  return path.join(homeDir.path, 'Library/LaunchAgents/dev.example.agent.plist');
}

/** Makes launchd hold the agent in the given domains alone. */
function holdIn(...domains: AgentDomain[]): void {
  vi.mocked(readDomainState).mockImplementation((_label, domain) =>
    Promise.resolve(
      domains.includes(domain) ? { domain, lastExitCode: undefined, loaded: true, pid: 123 } : { loaded: false },
    ),
  );
}

/** Writes a plist as though an earlier install left it, with its mtime at the epoch so that a rewrite shows. */
async function writeExistingPlist(contents: string): Promise<string> {
  const plistPath = findTestPlistPath();
  await mkdir(path.dirname(plistPath), { recursive: true });
  await writeFile(plistPath, contents);
  await utimes(plistPath, 0, 0);
  return plistPath;
}

// endregion | Helpers
