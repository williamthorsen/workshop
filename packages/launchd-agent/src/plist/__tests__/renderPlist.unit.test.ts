import { describe, expect, it } from 'vitest';

import { type AgentSpec, renderPlist } from '../renderPlist.ts';

const homebrewBin = '/usr/local/bin';

const spec: AgentSpec = {
  label: 'dev.example.agent',
  logDir: '/Users/someone/Library/Logs/example',
  programArguments: [
    '/Users/someone/.asdf/installs/nodejs/24.18.0/bin/node',
    '/Users/someone/repos/example.live/bin/example.js',
    'run',
  ],
  trigger: { startIntervalSec: 900 },
};

describe(renderPlist, () => {
  it('lists the program arguments in order', () => {
    expect(renderPlist(spec, { homebrewBin })).toContain(
      [
        '  <key>ProgramArguments</key>',
        '  <array>',
        ...spec.programArguments.map((argument) => `    <string>${argument}</string>`),
        '  </array>',
      ].join('\n'),
    );
  });

  it("puts the Homebrew bin on PATH ahead of launchd's default, sbin directories included", () => {
    expect(renderPlist(spec, { homebrewBin })).toContain(
      '<key>PATH</key>\n    <string>/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>',
    );
  });

  it("sets PATH to launchd's default when Homebrew is not known", () => {
    expect(renderPlist(spec)).toContain('<key>PATH</key>\n    <string>/usr/bin:/bin:/usr/sbin:/sbin</string>');
  });

  it('renders environment variables in key order alongside the default PATH', () => {
    const plist = renderPlist({ ...spec, environment: { TZ: 'UTC', LANG: 'en_US.UTF-8' } }, { homebrewBin });

    expect(plist).toMatch(/<key>LANG<\/key>[\s\S]*<key>PATH<\/key>[\s\S]*<key>TZ<\/key>/);
    expect(plist).toContain('<key>TZ</key>\n    <string>UTC</string>');
  });

  it("replaces the default PATH with the spec's own", () => {
    const plist = renderPlist({ ...spec, environment: { PATH: '/opt/tools/bin' } }, { homebrewBin });

    expect(plist).toContain('<key>PATH</key>\n    <string>/opt/tools/bin</string>');
    expect(plist).not.toContain('/usr/local/bin');
  });

  it('confines an agent without a domain to the Aqua session type of the gui domain', () => {
    expect(renderPlist(spec, { homebrewBin })).toContain(
      [
        `  <string>${spec.label}</string>`,
        '  <key>LimitLoadToSessionType</key>',
        '  <string>Aqua</string>',
        '  <key>ProgramArguments</key>',
      ].join('\n'),
    );
  });

  it('confines an agent in the user domain to the Background session type', () => {
    expect(renderPlist({ ...spec, domain: 'user' }, { homebrewBin })).toContain(
      '<key>LimitLoadToSessionType</key>\n  <string>Background</string>',
    );
  });

  it('sends each stream to its own log file under the log directory', () => {
    const plist = renderPlist(spec, { homebrewBin });

    expect(plist).toContain(`<key>StandardOutPath</key>\n  <string>${spec.logDir}/stdout.log</string>`);
    expect(plist).toContain(`<key>StandardErrorPath</key>\n  <string>${spec.logDir}/stderr.log</string>`);
  });

  it('starts an interval agent at load and every interval after, without keeping it alive', () => {
    const plist = renderPlist(spec, { homebrewBin });

    expect(plist).toContain('<key>RunAtLoad</key>\n  <true/>');
    expect(plist).toContain('<key>StartInterval</key>\n  <integer>900</integer>');
    expect(plist).not.toContain('KeepAlive');
  });

  it('starts a keep-alive agent at load and keeps it alive, without an interval', () => {
    const plist = renderPlist({ ...spec, trigger: { keepAlive: true } }, { homebrewBin });

    expect(plist).toContain('<key>RunAtLoad</key>\n  <true/>');
    expect(plist).toContain('<key>KeepAlive</key>\n  <true/>');
    expect(plist).not.toContain('StartInterval');
  });

  it('starts a run-at-load agent at load only, without an interval or keeping it alive', () => {
    const plist = renderPlist({ ...spec, trigger: { runAtLoad: true } }, { homebrewBin });

    expect(plist).toContain('<key>RunAtLoad</key>\n  <true/>');
    expect(plist).not.toContain('KeepAlive');
    expect(plist).not.toContain('StartInterval');
  });

  it('renders one calendar time as a dictionary of the fields that it sets, after the log paths', () => {
    const plist = renderPlist(
      { ...spec, trigger: { startCalendarInterval: { minute: 30, hour: 3 } } },
      { homebrewBin },
    );

    expect(plist).toContain(
      [
        '  <key>StandardOutPath</key>',
        `  <string>${spec.logDir}/stdout.log</string>`,
        '  <key>StartCalendarInterval</key>',
        '  <dict>',
        '    <key>Hour</key>',
        '    <integer>3</integer>',
        '    <key>Minute</key>',
        '    <integer>30</integer>',
        '  </dict>',
        '</dict>',
      ].join('\n'),
    );
    expect(plist).toContain('<key>RunAtLoad</key>\n  <true/>');
    expect(plist).not.toContain('KeepAlive');
    expect(plist).not.toContain('StartInterval<');
  });

  it.each([
    ['one calendar time', { hour: 3 }],
    ['several calendar times', [{ hour: 3 }, { weekday: 1 }]],
  ])('does not start a calendar agent at load when its trigger opts out, for %s', (_description, times) => {
    const plist = renderPlist(
      { ...spec, trigger: { runAtLoad: false, startCalendarInterval: times } },
      { homebrewBin },
    );

    expect(plist).toContain('</array>\n  <key>RunAtLoad</key>\n  <false/>\n  <key>StandardErrorPath</key>');
    expect(plist).not.toContain('<true/>');
  });

  it('renders a one-time list exactly as the bare time', () => {
    const time = { hour: 3, minute: 0 };

    expect(renderPlist({ ...spec, trigger: { startCalendarInterval: [time] } }, { homebrewBin })).toBe(
      renderPlist({ ...spec, trigger: { startCalendarInterval: time } }, { homebrewBin }),
    );
  });

  it('renders several calendar times as an array of dictionaries in the given order', () => {
    const plist = renderPlist(
      { ...spec, trigger: { startCalendarInterval: [{ weekday: 1, hour: 9 }, {}] } },
      { homebrewBin },
    );

    expect(plist).toContain(
      [
        '  <key>StartCalendarInterval</key>',
        '  <array>',
        '    <dict>',
        '      <key>Hour</key>',
        '      <integer>9</integer>',
        '      <key>Weekday</key>',
        '      <integer>1</integer>',
        '    </dict>',
        '    <dict>',
        '    </dict>',
        '  </array>',
      ].join('\n'),
    );
  });

  it('contains the label that launchctl addresses the agent by', () => {
    expect(renderPlist(spec, { homebrewBin })).toContain(`<key>Label</key>\n  <string>${spec.label}</string>`);
  });

  it('escapes a value holding a character that would otherwise open XML markup', () => {
    const plist = renderPlist(
      { ...spec, environment: { 'A&B': '<c>' }, programArguments: ['/Users/a&b/<c>/example.js'] },
      { homebrewBin },
    );

    expect(plist).toContain('<string>/Users/a&amp;b/&lt;c&gt;/example.js</string>');
    expect(plist).toContain('<key>A&amp;B</key>\n    <string>&lt;c&gt;</string>');
  });
});
