import { describe, expect, it } from 'vitest';

import { parsePlist } from '../parsePlist.ts';
import { renderPlist } from '../renderPlist.ts';

describe(parsePlist, () => {
  it('parses every value that renderPlist writes', () => {
    const plist = renderPlist({
      environment: { EMPTY: '', TOKENS: 'a<b>&c' },
      label: 'dev.example.agent',
      logDir: '/tmp/logs',
      programArguments: ['/usr/bin/true', ''],
      trigger: { startCalendarInterval: [{ hour: 3 }, { minute: 30, weekday: 1 }] },
    });

    expect(parsePlist(plist)).toStrictEqual({
      EnvironmentVariables: { EMPTY: '', PATH: '/usr/bin:/bin:/usr/sbin:/sbin', TOKENS: 'a<b>&c' },
      Label: 'dev.example.agent',
      LimitLoadToSessionType: 'Aqua',
      ProgramArguments: ['/usr/bin/true', ''],
      RunAtLoad: true,
      StandardErrorPath: '/tmp/logs/stderr.log',
      StandardOutPath: '/tmp/logs/stdout.log',
      StartCalendarInterval: [{ Hour: 3 }, { Minute: 30, Weekday: 1 }],
    });
  });

  it('reads a plist without a prolog, with comments, and with reformatted whitespace', () => {
    const plist = `<plist version="1.0"><!-- agent --><dict>
      <key>Off</key><false/><key>On</key><true></true>
      <key>Empty</key><array/><key>None</key><dict/><key>Blank</key><string/>
      <key>Count</key><integer> -7 </integer></dict></plist>`;

    expect(parsePlist(plist)).toStrictEqual({ Blank: '', Count: -7, Empty: [], None: {}, Off: false, On: true });
  });

  it('decodes quotes, apostrophes, and numeric character references', () => {
    expect(parsePlist('<plist><string>&quot;&apos;&#65;&#x42;</string></plist>')).toBe(`"'AB`);
  });

  it('keeps a __proto__ key as an ordinary entry', () => {
    const value = parsePlist('<plist><dict><key>__proto__</key><string>x</string></dict></plist>');

    expect(Object.getPrototypeOf(value)).toBe(Object.prototype);
    expect(Object.entries(value)).toStrictEqual([['__proto__', 'x']]);
  });

  it.each([
    ['a binary plist', 'bplist00', /binary/],
    ['an unsupported element', '<plist><real>1.5</real></plist>', /Unsupported element <real>/],
    ['an unclosed element', '<plist><string>x</plist>', /<string> is not closed/],
    ['markup inside text', '<plist><string>a<![CDATA[b]]></string></plist>', /contains markup/],
    ['a missing root', '<dict></dict>', /Expected <plist>/],
    ['a missing closing root', '<plist><true/>', /Expected <\/plist>/],
    ['trailing content', '<plist><true/></plist><true/>', /after <\/plist>/],
    ['a dictionary entry without a key', '<plist><dict><string>x</string></dict></plist>', /Expected <key>/],
    ['a key without a value', '<plist><dict><key>A</key></dict></plist>', /"A" does not have a value/],
    ['a repeated key', '<plist><dict><key>A</key><true/><key>A</key><true/></dict></plist>', /repeats the key "A"/],
    ['a non-integer', '<plist><integer>1.5</integer></plist>', /"1.5" is not an integer/],
    ['an unsafe integer', '<plist><integer>9007199254740993</integer></plist>', /is not an integer/],
    ['an unknown entity', '<plist><string>&nbsp;</string></plist>', /Unknown entity "&nbsp;"/],
    ['a bare ampersand', '<plist><string>a & b</string></plist>', /Unknown entity "&"/],
  ])('rejects %s', (_description, xml, message) => {
    expect(() => parsePlist(xml)).toThrow(message);
  });
});
