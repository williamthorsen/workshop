import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it, onTestFinished } from 'vitest';

import { disableBrowserSignin } from '../profile-preferences.ts';

describe(disableBrowserSignin, () => {
  it('creates the preferences of a new profile with browser sign-in turned off', () => {
    const profileDir = makeProfileDir();
    disableBrowserSignin(profileDir);
    expect(readPreferences(profileDir)).toBe('{"signin":{"allowed":false,"allowed_on_next_startup":false}}');
  });

  it('turns off browser sign-in in existing preferences and keeps every other preference', () => {
    const profileDir = makeProfileDir(
      JSON.stringify({
        browser: { has_seen_welcome_page: true },
        signin: { ProfileCreationInterceptionDeclinedPref: true, allowed: true },
      }),
    );
    disableBrowserSignin(profileDir);
    expect(JSON.parse(readPreferences(profileDir))).toStrictEqual({
      browser: { has_seen_welcome_page: true },
      signin: { ProfileCreationInterceptionDeclinedPref: true, allowed: false, allowed_on_next_startup: false },
    });
  });

  it('does not rewrite preferences in which browser sign-in is already off', () => {
    const content = '{ "signin": { "allowed": false, "allowed_on_next_startup": false } }';
    const profileDir = makeProfileDir(content);
    disableBrowserSignin(profileDir);
    expect(readPreferences(profileDir)).toBe(content);
  });

  it.each([
    ['does not parse', '{"signin":'],
    ['is not an object', '[]'],
    ['has a signin that is not an object', '{"signin":true}'],
  ])('leaves preferences that %s unchanged', (_case, content) => {
    const profileDir = makeProfileDir(content);
    disableBrowserSignin(profileDir);
    expect(readPreferences(profileDir)).toBe(content);
  });

  it('leaves preferences that cannot be read unchanged', () => {
    const content = '{"browser":{"has_seen_welcome_page":true}}';
    const profileDir = makeProfileDir(content);
    const file = `${profileDir}/Default/Preferences`;
    fs.chmodSync(file, 0o000);
    disableBrowserSignin(profileDir);
    fs.chmodSync(file, 0o600);
    expect(readPreferences(profileDir)).toBe(content);
  });
});

// region | Helpers

/** Creates a scratch profile directory, removed when the test finishes, with the given preferences when given any. */
function makeProfileDir(preferences?: string): string {
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'thor-chrome-preferences-'));
  onTestFinished(() => fs.rmSync(profileDir, { force: true, recursive: true }));
  if (preferences !== undefined) {
    fs.mkdirSync(`${profileDir}/Default`);
    fs.writeFileSync(`${profileDir}/Default/Preferences`, preferences);
  }
  return profileDir;
}

/** Returns the content of a profile's preferences file. */
function readPreferences(profileDir: string): string {
  return fs.readFileSync(`${profileDir}/Default/Preferences`, 'utf8');
}

// endregion | Helpers
