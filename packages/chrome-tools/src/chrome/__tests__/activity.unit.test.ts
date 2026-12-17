import fs from 'node:fs';

import { describe, expect, it, onTestFinished, vi } from 'vitest';

import type { CommandResult } from '../../shared/run-command.ts';
import { makeErrnoError } from '../../test-utils/errno-error.ts';
import { readActivitySignature } from '../activity.ts';
import { makeFakeThorChrome } from '../test-utils/fake-thor-chrome.ts';

const PROFILE = { name: 'thrive', pid: '4242', port: '9000', proxyPid: undefined };
const TAB = { id: 'A', title: 'Inbox', type: 'page', url: 'http://localhost:4798/' };

describe(readActivitySignature, () => {
  it('returns the same digest for two reads of an unchanged browser', () => {
    const browser = makeBrowser([TAB]);
    fs.mkdirSync(`${browser.profileDir}/Default/Sessions`, { recursive: true });
    fs.writeFileSync(`${browser.profileDir}/Default/Sessions/Session_1`, '');
    expect(browser.read()).toMatch(/^[\da-f]{64}$/);
    expect(browser.read()).toBe(browser.read());
  });

  it.each([
    ['a URL changes', [{ ...TAB, url: 'http://localhost:4798/sent' }]],
    ['a title changes', [{ ...TAB, title: 'Sent' }]],
    ['a tab opens', [TAB, { ...TAB, id: 'B' }]],
    ['the only tab closes', []],
  ])('returns another digest when %s', (_case, targets) => {
    const browser = makeBrowser([TAB]);
    const before = browser.read();
    browser.answer = { status: 0, stdout: JSON.stringify(targets) };
    expect(browser.read()).not.toBe(before);
  });

  it('ignores targets that are not pages, and the order in which tabs are listed', () => {
    const browser = makeBrowser([TAB, { ...TAB, id: 'B' }]);
    const before = browser.read();
    browser.answer = { status: 0, stdout: JSON.stringify([{ ...TAB, id: 'B' }, TAB, { ...TAB, type: 'worker' }]) };
    expect(browser.read()).toBe(before);
  });

  it.each([['Sessions/Session_1'], ['Sessions/Tabs_1'], ['History']])(
    'returns another digest when %s is written',
    (file) => {
      const browser = makeBrowser([TAB]);
      fs.mkdirSync(`${browser.profileDir}/Default/Sessions`, { recursive: true });
      const path = `${browser.profileDir}/Default/${file}`;
      fs.writeFileSync(path, '');
      fs.utimesSync(path, 1000, 1000);
      fs.utimesSync(`${browser.profileDir}/Default/Sessions`, 1000, 1000);
      const before = browser.read();
      fs.utimesSync(path, 2000, 2000);
      expect(browser.read()).not.toBe(before);
    },
  );

  it('returns a digest for a profile that has written neither session nor history files', () => {
    expect(makeBrowser([TAB]).read()).toMatch(/^[\da-f]{64}$/);
  });

  it.each([
    ['curl fails', { status: 7, stdout: '' }],
    ['the body is not JSON', { status: 0, stdout: '<html>' }],
    ['the body is not an array', { status: 0, stdout: '{"id":"A"}' }],
  ])('returns undefined when %s', (_case, answer) => {
    const browser = makeBrowser([TAB]);
    browser.answer = answer;
    expect(browser.read()).toBeUndefined();
  });

  it('returns undefined when the session files cannot be read', () => {
    const browser = makeBrowser([TAB]);
    fs.mkdirSync(`${browser.profileDir}/Default/Sessions`, { recursive: true });
    const readdir = vi.spyOn(fs, 'readdirSync').mockImplementation(() => {
      throw makeErrnoError('EACCES');
    });
    onTestFinished(() => {
      readdir.mockRestore();
    });
    expect(browser.read()).toBeUndefined();
  });

  it('returns undefined for a browser without a debugging port', () => {
    const fake = makeFakeThorChrome();
    fake.makeProfile('thrive');
    expect(readActivitySignature(fake.makeInvocation(), { ...PROFILE, port: undefined })).toBeUndefined();
  });
});

// region | Helpers

/** A fake browser whose `/json/list` answer a test replaces between reads. */
interface FakeBrowser {
  answer: Partial<CommandResult>;
  profileDir: string;
  read: () => string | undefined;
}

/** Builds a fake browser for profile `thrive` that lists the targets. */
function makeBrowser(targets: readonly object[]): FakeBrowser {
  const browser: FakeBrowser = {
    answer: { status: 0, stdout: JSON.stringify(targets) },
    profileDir: '',
    read: () => readActivitySignature(fake.makeInvocation(), PROFILE),
  };
  const fake = makeFakeThorChrome({
    run: (program) => ({ status: 0, stderr: '', stdout: '', ...(program === 'curl' && browser.answer) }),
  });
  browser.profileDir = fake.makeProfile('thrive');
  return browser;
}

// endregion | Helpers
