import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  deriveProfileState,
  findBrowserPid,
  findProcessProfile,
  findProxy,
  readIsHeadless,
  resolveProfileState,
} from '../browser-process.ts';
import { type FakeThorChrome, makeFakeThorChrome } from '../test-utils/fake-thor-chrome.ts';

describe(deriveProfileState, () => {
  it("reports debugging, with the mode, when the port's browser path is the profile's", () => {
    const fake = makeFakeThorChrome({
      results: { [VERSION_CALL]: { stdout: composeVersion('/devtools/browser/B', true) } },
    });
    const dir = makeRecordedProfile(fake, '/devtools/browser/B');
    expect(deriveProfileState(fake.makeInvocation(), dir, '9321')).toStrictEqual({
      isHeadless: true,
      pid: undefined,
      port: '9321',
      proxyPid: undefined,
      state: 'debugging',
    });
  });

  it("reports unknown when the port's browser is another profile's", () => {
    const fake = makeFakeThorChrome({
      results: { [VERSION_CALL]: { stdout: composeVersion('/devtools/browser/X', false) } },
    });
    const dir = makeRecordedProfile(fake, '/devtools/browser/B');
    expect(deriveProfileState(fake.makeInvocation(), dir, '9321')).toMatchObject({ pid: undefined, state: 'unknown' });
  });

  it('reports unknown when the port answers without a browser identity or a user agent', () => {
    const fake = makeFakeThorChrome({
      results: { [VERSION_CALL]: { stdout: '{"webSocketDebuggerUrl":"ws://127.0.0.1:9321/devtools/browser/B"}' } },
    });
    const dir = makeRecordedProfile(fake, '/devtools/browser/B');
    expect(deriveProfileState(fake.makeInvocation(), dir, '9321')).toMatchObject({ state: 'unknown' });
  });

  it('reports stopped when nothing listens and the profile holds no SingletonLock', () => {
    const fake = makeFakeThorChrome({ results: { [VERSION_CALL]: { status: 7 } } });
    const dir = fake.makeProfile('thrive');
    expect(deriveProfileState(fake.makeInvocation(), dir, '9321')).toMatchObject({ pid: undefined, state: 'stopped' });
  });

  it('reports unknown when nothing listens but the profile holds a SingletonLock, even a dangling one', () => {
    const fake = makeFakeThorChrome({ results: { [VERSION_CALL]: { status: 7 } } });
    const dir = fake.makeProfile('thrive');
    fs.symlinkSync('host-4242', `${dir}/SingletonLock`);
    expect(deriveProfileState(fake.makeInvocation(), dir, '9321')).toMatchObject({ state: 'unknown' });
  });

  it('reports unknown when a listener on the port does not answer as DevTools', () => {
    const fake = makeFakeThorChrome({ results: { [VERSION_CALL]: { status: 52 } } });
    const dir = fake.makeProfile('thrive');
    expect(deriveProfileState(fake.makeInvocation(), dir, '9321')).toMatchObject({ state: 'unknown' });
  });
});

describe(findBrowserPid, () => {
  it('ignores a helper process, which has --type=, and finds the browser beside it', () => {
    const fake = makeFakeWithProcesses((profilesDir) => ({
      '11': `chrome --type=renderer --user-data-dir=${profilesDir}/thrive`,
      '12': `chrome --remote-debugging-port=9321 --user-data-dir=${profilesDir}/thrive`,
    }));
    expect(findBrowserPid(fake.makeInvocation(), `${fake.profilesDir}/thrive`)).toStrictEqual({
      isReadable: true,
      pid: '12',
    });
  });

  it('finds no browser when only a helper process matches', () => {
    const fake = makeFakeWithProcesses((profilesDir) => ({
      '11': `chrome --type=renderer --user-data-dir=${profilesDir}/thrive`,
    }));
    expect(findBrowserPid(fake.makeInvocation(), `${fake.profilesDir}/thrive`)).toStrictEqual({
      isReadable: true,
      pid: undefined,
    });
  });

  it('does not mistake a profile whose name extends the searched one for that profile', () => {
    const fake = makeFakeWithProcesses((profilesDir) => ({
      '21': `chrome --user-data-dir=${profilesDir}/thrive-2`,
    }));
    const invocation = fake.makeInvocation();
    expect(findBrowserPid(invocation, `${fake.profilesDir}/thrive`)).toStrictEqual({
      isReadable: true,
      pid: undefined,
    });
    expect(findBrowserPid(invocation, `${fake.profilesDir}/thrive-2`)).toStrictEqual({ isReadable: true, pid: '21' });
  });
});

describe(readIsHeadless, () => {
  it.each([
    ['chrome --headless --user-data-dir=/p', true],
    ['chrome --user-data-dir=/p --headless=new', true],
    ['chrome --headless', true],
    ['chrome --headless-mode-flag --user-data-dir=/p', false],
    ['chrome --user-data-dir=/p', false],
  ])('reads %s as headless: %s', (command, isHeadless) => {
    const fake = makeFakeThorChrome({ results: { 'ps -o command= -p 7': { stdout: `${command}\n` } } });
    expect(readIsHeadless(fake.makeInvocation(), '7')).toBe(isHeadless);
  });
});

describe(resolveProfileState, () => {
  it('reads the mode of a running browser and leaves it unset when none is found', () => {
    const fake = makeFakeWithProcesses((profilesDir) => ({
      '31': `chrome --remote-debugging-port=9321 --headless --user-data-dir=${profilesDir}/thrive`,
      '32': `chrome --user-data-dir=${profilesDir}/atlas`,
    }));
    const invocation = fake.makeInvocation();
    expect(resolveProfileState(invocation, `${fake.profilesDir}/thrive`)).toStrictEqual({
      isHeadless: true,
      pid: '31',
      port: '9321',
      proxyPid: undefined,
      state: 'debugging',
    });
    expect(resolveProfileState(invocation, `${fake.profilesDir}/atlas`)).toMatchObject({
      isHeadless: false,
      state: 'running-without-port',
    });
    expect(resolveProfileState(invocation, `${fake.profilesDir}/gone`)).toMatchObject({
      isHeadless: undefined,
      state: 'stopped',
    });
  });

  it("reads the advertised port from the proxy of a browser on port 0, ignoring another profile's proxy", () => {
    const fake = makeFakeWithProcesses((profilesDir) => ({
      '41': `chrome --remote-debugging-port=0 --user-data-dir=${profilesDir}/thrive`,
      '42': `node /bin/thor-chrome.js serve-proxy --port 20321 --profile-dir ${profilesDir}/thrive --browser-pid 41`,
      '43': `node /bin/thor-chrome.js serve-proxy --port 20999 --profile-dir ${profilesDir}/thrive-2 --browser-pid 44`,
    }));
    expect(resolveProfileState(fake.makeInvocation(), `${fake.profilesDir}/thrive`)).toStrictEqual({
      isHeadless: false,
      pid: '41',
      port: '20321',
      proxyPid: '42',
      state: 'debugging',
    });
    expect(fake.calls).toContainEqual({
      args: ['--silent', '--fail', '--max-time', '1', 'http://127.0.0.1:20321/json/version'],
      program: 'curl',
    });
  });

  it('reports a browser on port 0 without a proxy as unresponsive, without a port', () => {
    const fake = makeFakeWithProcesses((profilesDir) => ({
      '41': `chrome --remote-debugging-port=0 --user-data-dir=${profilesDir}/thrive`,
    }));
    expect(resolveProfileState(fake.makeInvocation(), `${fake.profilesDir}/thrive`)).toStrictEqual({
      isHeadless: false,
      pid: '41',
      port: undefined,
      proxyPid: undefined,
      state: 'unresponsive',
    });
  });

  it('derives the state from the endpoint when the process list is unreadable and the expected port is given', () => {
    const fake = makeFakeThorChrome({ results: { pgrep: { status: 3 }, [VERSION_CALL]: { status: 7 } } });
    const dir = fake.makeProfile('thrive');
    const invocation = fake.makeInvocation();
    expect(resolveProfileState(invocation, dir, '9321')).toMatchObject({ state: 'stopped' });
    expect(resolveProfileState(invocation, dir)).toMatchObject({ state: 'unknown' });
  });

  it('reads a browser launched on a fixed port as serving that port itself, without looking for a proxy', () => {
    const fake = makeFakeWithProcesses((profilesDir) => ({
      '41': `chrome --remote-debugging-port=20321 --user-data-dir=${profilesDir}/thrive`,
    }));
    expect(resolveProfileState(fake.makeInvocation(), `${fake.profilesDir}/thrive`)).toMatchObject({
      port: '20321',
      proxyPid: undefined,
      state: 'debugging',
    });
    expect(fake.calls.filter((call) => call.program === 'pgrep')).toHaveLength(1);
  });
});

describe(findProxy, () => {
  it('does not mistake the browser for its proxy', () => {
    const fake = makeFakeWithProcesses((profilesDir) => ({
      '41': `chrome --remote-debugging-port=0 --user-data-dir=${profilesDir}/thrive`,
    }));
    expect(findProxy(fake.makeInvocation(), `${fake.profilesDir}/thrive`)).toBeUndefined();
  });
});

describe(findProcessProfile, () => {
  it('names the profile of a browser and of a proxy, and nothing for another process', () => {
    const fake = makeFakeWithProcesses((profilesDir) => ({
      '41': `chrome --remote-debugging-port=0 --user-data-dir=${profilesDir}/thrive`,
      '42': `node /bin/thor-chrome.js serve-proxy --port 20321 --profile-dir ${profilesDir}/atlas --browser-pid 41`,
      '43': 'nginx: master process',
    }));
    const invocation = fake.makeInvocation();
    expect(findProcessProfile(invocation, '41')).toBe('thrive');
    expect(findProcessProfile(invocation, '42')).toBe('atlas');
    expect(findProcessProfile(invocation, '43')).toBeUndefined();
  });
});

// region | Helpers

/** The `curl` call with which the derivation reads the endpoint on port 9321. */
const VERSION_CALL = 'curl --silent --max-time 1 http://127.0.0.1:9321/json/version';

/** Returns a `/json/version` document for a browser with the given target path and mode. */
function composeVersion(browserPath: string, isHeadless: boolean): string {
  const userAgent = `Mozilla/5.0 (Macintosh) AppleWebKit/537.36 ${isHeadless ? 'HeadlessChrome' : 'Chrome'}/131.0`;
  return JSON.stringify({ 'User-Agent': userAgent, webSocketDebuggerUrl: `ws://127.0.0.1:9321${browserPath}` });
}

/**
 * Builds a fake whose `pgrep -f` matches its pattern against a process table, as the real one does, and whose `ps`
 * prints each process's command line.
 */
function makeFakeWithProcesses(buildTable: (profilesDir: string) => Record<string, string>): FakeThorChrome {
  let table: Record<string, string> = {};
  const fake = makeFakeThorChrome({
    run: (program, args) => {
      if (program === 'pgrep') {
        const pattern = new RegExp(args[1] ?? '');
        const pids = Object.keys(table).filter((pid) => pattern.test(table[pid] ?? ''));
        return { status: pids.length === 0 ? 1 : 0, stderr: '', stdout: pids.map((pid) => `${pid}\n`).join('') };
      }
      if (program === 'ps') {
        const command = table[args.at(-1) ?? ''];
        return command === undefined
          ? { status: 1, stderr: '', stdout: '' }
          : { status: 0, stderr: '', stdout: `${command}\n` };
      }
      return { status: 0, stderr: '', stdout: '' };
    },
  });
  table = buildTable(fake.profilesDir);
  return fake;
}

/** Creates profile `thrive` with a `DevToolsActivePort` that records the given browser path and a `SingletonLock`. */
function makeRecordedProfile(fake: FakeThorChrome, browserPath: string): string {
  const dir = fake.makeProfile('thrive');
  fs.writeFileSync(`${dir}/DevToolsActivePort`, `53001\n${browserPath}\n`);
  fs.symlinkSync('host-4242', `${dir}/SingletonLock`);
  return dir;
}

// endregion | Helpers
