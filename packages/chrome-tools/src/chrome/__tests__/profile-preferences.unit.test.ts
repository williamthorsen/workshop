import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { disableBrowserSignin } from '../profile-preferences.ts';

let profileDir: string;

beforeEach(() => {
  profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'thor-chrome-preferences-'));
});

afterEach(() => {
  fs.rmSync(profileDir, { force: true, recursive: true });
});

describe('disableBrowserSignin', () => {
  it('creates the preferences of a new profile with browser sign-in turned off', () => {
    disableBrowserSignin(profileDir);
    expect(readPreferences()).toBe('{"signin":{"allowed":false}}');
  });

  it('turns off browser sign-in in existing preferences and keeps every other preference', () => {
    writePreferences(
      JSON.stringify({
        browser: { has_seen_welcome_page: true },
        signin: { ProfileCreationInterceptionDeclinedPref: true, allowed: true },
      }),
    );
    disableBrowserSignin(profileDir);
    expect(JSON.parse(readPreferences())).toStrictEqual({
      browser: { has_seen_welcome_page: true },
      signin: { ProfileCreationInterceptionDeclinedPref: true, allowed: false },
    });
  });

  it('does not rewrite preferences in which browser sign-in is already off', () => {
    const content = '{ "signin": { "allowed": false } }';
    writePreferences(content);
    disableBrowserSignin(profileDir);
    expect(readPreferences()).toBe(content);
  });

  it.each([
    ['does not parse', '{"signin":'],
    ['is not an object', '[]'],
    ['has a signin that is not an object', '{"signin":true}'],
  ])('leaves preferences that %s unchanged', (_case, content) => {
    writePreferences(content);
    disableBrowserSignin(profileDir);
    expect(readPreferences()).toBe(content);
  });
});

// region | Helpers

/** Returns the content of the profile's preferences file. */
function readPreferences(): string {
  return fs.readFileSync(`${profileDir}/Default/Preferences`, 'utf8');
}

/** Writes the profile's preferences file. */
function writePreferences(content: string): void {
  fs.mkdirSync(`${profileDir}/Default`, { recursive: true });
  fs.writeFileSync(`${profileDir}/Default/Preferences`, content);
}

// endregion | Helpers
