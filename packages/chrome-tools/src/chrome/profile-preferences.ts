import fs from 'node:fs';

/** The file, relative to a profile directory, in which Chromium keeps the default browser profile's preferences. */
const PREFERENCES_FILE = 'Default/Preferences';

/**
 * Sets `signin.allowed` and `signin.allowed_on_next_startup` to `false` in a profile's preferences, creating the file
 * for a new profile, which turns off browser sign-in and with it the offer to create a browser profile when a Google
 * account signs in on a web page. Chromium overwrites `signin.allowed` at startup with `allowed_on_next_startup`, so
 * the second key is the one that holds. Every other preference is kept. A file that does not parse as a JSON object,
 * or whose `signin` is not an object, is left as it is, because Chromium recovers what it can from such a file and a
 * rewrite would discard that.
 *
 * Chromium rewrites the file while it runs, so the caller writes it only while the profile's browser is not running.
 */
export function disableBrowserSignin(profileDir: string): void {
  const file = `${profileDir}/${PREFERENCES_FILE}`;
  const preferences = readPreferences(file);
  if (preferences === undefined) return;

  const signin = preferences['signin'] ?? {};
  if (!isRecord(signin) || (signin['allowed'] === false && signin['allowed_on_next_startup'] === false)) return;

  fs.mkdirSync(`${profileDir}/Default`, { recursive: true });
  const disabled = { ...signin, allowed: false, allowed_on_next_startup: false };
  fs.writeFileSync(file, JSON.stringify({ ...preferences, signin: disabled }));
}

// region | Helpers

/** Returns whether a value is a non-array object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Returns the preferences in a file, an empty set when the file is absent, or `undefined` when it cannot be read or is
 * not an object.
 */
function readPreferences(file: string): Record<string, unknown> | undefined {
  let content: string;
  try {
    content = fs.readFileSync(file, 'utf8');
  } catch (error: unknown) {
    return isRecord(error) && error['code'] === 'ENOENT' ? {} : undefined;
  }
  try {
    const parsed: unknown = JSON.parse(content);
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

// endregion | Helpers
