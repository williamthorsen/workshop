import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type AgentSpec, type AgentTrigger, renderPlist } from '../../plist/renderPlist.ts';
import { readAgentSpec } from '../readAgentSpec.ts';

const { homeDir } = vi.hoisted(() => ({ homeDir: { path: '' } }));

vi.mock('node:os', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:os')>()),
  homedir: () => homeDir.path,
}));

const LABEL = 'dev.example.agent';

const TRIGGERS: ReadonlyArray<[string, AgentTrigger]> = [
  ['run at load', { runAtLoad: true }],
  ['an interval', { startIntervalSec: 900 }],
  ['one calendar time', { startCalendarInterval: { hour: 3, minute: 0 } }],
  ['several calendar times', { startCalendarInterval: [{ hour: 3 }, { minute: 30, weekday: 0 }] }],
  ['one calendar time without the start at load', { runAtLoad: false, startCalendarInterval: { hour: 3 } }],
  [
    'several calendar times without the start at load',
    { runAtLoad: false, startCalendarInterval: [{ hour: 3 }, { weekday: 0 }] },
  ],
  ['keep alive', { keepAlive: true }],
];

describe(readAgentSpec, () => {
  beforeEach(async () => {
    homeDir.path = await mkdtemp(path.join(tmpdir(), 'launchd-agent-'));
    await mkdir(path.dirname(findTestPlistPath()), { recursive: true });
  });

  afterEach(async () => {
    await rm(homeDir.path, { force: true, recursive: true });
  });

  it.each(TRIGGERS)('returns a spec that renders back to the plist, for %s', async (_description, trigger) => {
    const plist = renderPlist(buildSpec({ trigger }), { homebrewBin: '/opt/homebrew/bin' });
    await writeFile(findTestPlistPath(), plist);

    const spec = await readAgentSpec(LABEL);

    expect(spec?.trigger).toStrictEqual(trigger);
    expect(spec && renderPlist(spec)).toBe(plist);
  });

  it('returns the environment that the plist sets, including the PATH that renderPlist added', async () => {
    await writeFile(findTestPlistPath(), renderPlist(buildSpec({ environment: { NODE_ENV: 'production' } })));

    const spec = await readAgentSpec(LABEL);

    expect(spec).toStrictEqual({
      ...buildSpec(),
      domain: 'gui',
      environment: { NODE_ENV: 'production', PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
    });
  });

  it.each([
    ['gui', 'Aqua'],
    ['user', 'Background'],
  ] as const)('returns the %s domain of a plist confined to %s', async (domain, sessionType) => {
    const plist = renderPlist(buildSpec({ domain }));
    await writeFile(findTestPlistPath(), plist);

    const spec = await readAgentSpec(LABEL);

    expect(plist).toContain(`<string>${sessionType}</string>`);
    expect(spec?.domain).toBe(domain);
    expect(spec && renderPlist(spec)).toBe(plist);
  });

  it('omits the domain of a plist that does not set LimitLoadToSessionType', async () => {
    await writeFile(
      findTestPlistPath(),
      replace(/<key>LimitLoadToSessionType<\/key>\n\s*<string>Aqua<\/string>\n/, ''),
    );

    const spec = await readAgentSpec(LABEL);

    expect(spec).toStrictEqual({ ...buildSpec(), environment: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin' } });
  });

  it('round-trips arguments and variables that need escaping', async () => {
    const plist = renderPlist(
      buildSpec({ environment: { QUERY: 'a&b<c>' }, programArguments: ['/usr/bin/env', '<&>', ''] }),
    );
    await writeFile(findTestPlistPath(), plist);

    const spec = await readAgentSpec(LABEL);

    expect(spec?.programArguments).toStrictEqual(['/usr/bin/env', '<&>', '']);
    expect(spec && renderPlist(spec)).toBe(plist);
  });

  it('resolves with undefined when the plist does not exist', async () => {
    await expect(readAgentSpec(LABEL)).resolves.toBeUndefined();
  });

  it('rejects, naming the path, when the plist cannot be read', async () => {
    await writeFile(findTestPlistPath(), renderPlist(buildSpec()));
    await chmod(findTestPlistPath(), 0o000);

    await expect(readAgentSpec(LABEL)).rejects.toThrow(findTestPlistPath());
  });

  it.each([
    ['a binary plist', 'bplist00', /binary/],
    ['an unknown key', replace('<key>Label</key>', '<key>Disabled</key>\n  <true/>\n  <key>Label</key>'), /`Disabled`/],
    ['a missing label', replace(`<key>Label</key>\n  <string>${LABEL}</string>\n`, ''), /`Label` is missing/],
    ['a missing RunAtLoad', replace('<key>RunAtLoad</key>\n  <true/>\n', ''), /`RunAtLoad` must be true or false/],
    [
      'RunAtLoad set to false without a calendar trigger',
      replace('<key>RunAtLoad</key>\n  <true/>', '<key>RunAtLoad</key>\n  <false/>'),
      /`RunAtLoad` can be false only with `StartCalendarInterval`/,
    ],
    ['an empty ProgramArguments', replace(/<array>[\s\S]*?<\/array>/, '<array/>'), /must name a program/],
    ['a non-string argument', replace('<string>/usr/bin/true</string>', '<integer>1</integer>'), /item 1 must be/],
    [
      'a non-string variable',
      replace(/<key>PATH<\/key>\n\s*<string>[^<]*<\/string>/, '<key>PATH</key><true/>'),
      /PATH/,
    ],
    ['an unknown session type', replace('<string>Aqua</string>', '<string>System</string>'), /LimitLoadToSessionType/],
    ['log paths in two directories', replace('/logs/stderr.log', '/other/stderr.log'), /one directory/],
    ['an empty log directory', replace('/tmp/logs/stdout.log', '/stdout.log'), /one directory/],
    [
      'KeepAlive set to false',
      replace('<key>Label</key>', '<key>KeepAlive</key>\n  <false/>\n  <key>Label</key>'),
      /`KeepAlive` must be true/,
    ],
    [
      'two trigger keys',
      append('<key>StartInterval</key><integer>60</integer><key>KeepAlive</key><true/>'),
      /more than one/,
    ],
    [
      'a calendar array of one time',
      append('<key>StartCalendarInterval</key><array><dict/></array>'),
      /at least two times/,
    ],
    [
      'an unknown calendar field',
      append('<key>StartCalendarInterval</key><dict><key>Second</key><integer>1</integer></dict>'),
      /`Second`/,
    ],
  ])('rejects %s, naming the path', async (_description, xml, message) => {
    await writeFile(findTestPlistPath(), xml);

    const rejection = readAgentSpec(LABEL);

    await expect(rejection).rejects.toThrow(findTestPlistPath());
    await expect(rejection).rejects.toThrow(message);
  });
});

// region | Helpers

/** Returns the default spec's plist with the entries inserted before its closing `</dict>`. */
function append(entries: string): string {
  return renderPlist(buildSpec()).replace(/<\/dict>\n<\/plist>/, () => `${entries}\n</dict>\n</plist>`);
}

/** Builds a spec for the test label, with the given fields replaced. */
function buildSpec(overrides: Partial<AgentSpec> = {}): AgentSpec {
  return {
    label: LABEL,
    logDir: '/tmp/logs',
    programArguments: ['/usr/bin/true'],
    trigger: { runAtLoad: true },
    ...overrides,
  };
}

/** Locates the plist that the test label names under the temporary home directory. */
function findTestPlistPath(): string {
  return path.join(homeDir.path, 'Library/LaunchAgents', `${LABEL}.plist`);
}

/** Returns the default spec's plist with the first match of the pattern replaced. */
function replace(pattern: string | RegExp, replacement: string): string {
  return renderPlist(buildSpec()).replace(pattern, () => replacement);
}

// endregion | Helpers
