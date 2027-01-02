import fs from 'node:fs';

/** The file in which a browser started with `--remote-debugging-port=0` records the port that it chose. */
export const DEVTOOLS_ACTIVE_PORT_FILE = 'DevToolsActivePort';

/** Returns the port recorded on the first line of a profile's `DevToolsActivePort`, or `undefined` without one. */
export function readDevtoolsActivePort(profileDir: string): string | undefined {
  return /^(\d+)(?:\n|$)/.exec(readDevtoolsActivePortFile(profileDir))?.[1];
}

/**
 * Returns the browser target path recorded on the second line of a profile's `DevToolsActivePort`, such as
 * `/devtools/browser/<id>`, which identifies the browser that wrote it, or `undefined` without one.
 */
export function readDevtoolsBrowserPath(profileDir: string): string | undefined {
  return /^\d+\n(\/devtools\/browser\/\S+)(?:\n|$)/.exec(readDevtoolsActivePortFile(profileDir))?.[1];
}

/**
 * Removes a profile's `DevToolsActivePort`, which a browser leaves behind after a crash, so that a launch that starts
 * the browser reads only the port that the new browser records.
 */
export function removeDevtoolsActivePort(profileDir: string): void {
  fs.rmSync(`${profileDir}/${DEVTOOLS_ACTIVE_PORT_FILE}`, { force: true });
}

// region | Helpers

/** Returns the content of a profile's `DevToolsActivePort`, or an empty string when it cannot be read. */
function readDevtoolsActivePortFile(profileDir: string): string {
  try {
    return fs.readFileSync(`${profileDir}/${DEVTOOLS_ACTIVE_PORT_FILE}`, 'utf8');
  } catch {
    return '';
  }
}

// endregion | Helpers
