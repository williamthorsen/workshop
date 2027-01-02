import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import { type FakeThorChrome, LAUNCHED_BROWSER_PORT, LAUNCHED_PID } from '../test-utils/fake-thor-chrome.ts';
import { makeExecutable, makeLaunchFake } from '../test-utils/launch-fixtures.ts';
import { runThorChrome } from '../thor-chrome.ts';

describe('launch without the process list', () => {
  it('starts a stopped profile and serves it through a proxy that watches the spawned PID', async () => {
    const fake = makeLaunchFake({
      isBrowserListed: false,
      results: { pgrep: { status: 3 }, [VERSION_CALL]: { status: 7 } },
    });
    await expect(run(fake, [])).resolves.toBe(0);
    expect(fake.captured.stdout()).toBe(
      "chrome: profile 'widget-321' on port 20321\nDevTools: http://127.0.0.1:20321/json/version\n",
    );
    expect(fake.spawned.map((spawn) => spawn.args.at(-1))).toStrictEqual(['--no-startup-window', LAUNCHED_PID]);
  });

  it('opens the pages in a browser that answers on the port with the profile identity, starting nothing', async () => {
    const fake = makeLaunchFake({
      results: { pgrep: { status: 3 }, [VERSION_CALL]: { stdout: composeVersion(false) } },
    });
    makeAnsweringProfile(fake);
    await expect(run(fake, ['http://x'])).resolves.toBe(0);
    expect(fake.spawned).toStrictEqual([]);
    expect(fake.opened).toStrictEqual([{ port: '20321', url: 'http://x' }]);
  });

  it('refuses a windowed launch against a headless browser found on the port', async () => {
    const fake = makeLaunchFake({
      results: { pgrep: { status: 3 }, [VERSION_CALL]: { stdout: composeVersion(true) } },
    });
    makeAnsweringProfile(fake);
    await expect(run(fake, ['--json'])).resolves.toBe(1);
    expect(fake.readReport()['error']).toStrictEqual({
      code: 'mode-mismatch',
      message: "profile 'widget-321' is running headless, so a windowed launch cannot use it",
    });
    expect(fake.readReport()['profile']).toMatchObject({ name: 'widget-321', pid: null, state: 'debugging' });
    expect(fake.spawned).toStrictEqual([]);
  });

  it('refuses a profile that holds a SingletonLock while nothing answers on the port', async () => {
    const fake = makeLaunchFake({ results: { pgrep: { status: 3 }, [VERSION_CALL]: { status: 7 } } });
    fs.symlinkSync('host-4242', `${fake.makeProfile('widget-321')}/SingletonLock`);
    await expect(run(fake, ['--json'])).resolves.toBe(1);
    expect(fake.readReport()['error']).toMatchObject({ code: 'process-list-unavailable' });
    expect(fake.spawned).toStrictEqual([]);
  });

  it('refuses a launch through open, whose browser only the process list can find', async () => {
    const fake = makeLaunchFake({
      results: { launchctl: { stdout: 'Background\n' }, pgrep: { status: 3 }, [VERSION_CALL]: { status: 7 } },
    });
    fake.env['THOR_CHROME_APP'] = makeExecutable(fake, '/Applications/Fake.app/Contents/MacOS/fake');
    await expect(run(fake, ['--json'])).resolves.toBe(1);
    expect(fake.readReport()['error']).toMatchObject({ code: 'process-list-unavailable' });
    expect(fake.calls.some((call) => call.program === 'open')).toBe(false);
  });
});

// region | Helpers

/** The `curl` call with which a launch reads the endpoint of the derived profile's port without the process list. */
const VERSION_CALL = 'curl --silent --max-time 1 http://127.0.0.1:20321/json/version';

/** Returns a `/json/version` document for the browser that `makeAnsweringProfile` records, in the given mode. */
function composeVersion(isHeadless: boolean): string {
  const userAgent = `Mozilla/5.0 (Macintosh) AppleWebKit/537.36 ${isHeadless ? 'HeadlessChrome' : 'Chrome'}/131.0`;
  return JSON.stringify({ 'User-Agent': userAgent, webSocketDebuggerUrl: 'ws://127.0.0.1:20321/devtools/browser/B' });
}

/** Creates the derived profile as a running browser leaves it: recorded, locked, and with its browser path recorded. */
function makeAnsweringProfile(fake: FakeThorChrome): void {
  const record = { branch: '321', origin: 'derived', repo: 'widget', repo_dir: fake.workRepoDir };
  const dir = fake.makeProfile('widget-321', record);
  fs.writeFileSync(`${dir}/DevToolsActivePort`, `${LAUNCHED_BROWSER_PORT}\n/devtools/browser/B\n`);
  fs.symlinkSync('host-4242', `${dir}/SingletonLock`);
}

/** Runs thor-chrome against the fake. */
function run(fake: FakeThorChrome, args: string[]): Promise<number> {
  return runThorChrome(args, fake.captured.output, fake.deps);
}

// endregion | Helpers
