import { execFile } from 'node:child_process';

import type { ExpiryNotice } from './buildExpiryNotice.ts';

/**
 * Posts a macOS notification through `osascript`, passing the title and body as arguments of the script so that no
 * text can break its AppleScript quoting. Rejects with the tool's stderr when it fails.
 */
export function postNotification(
  { body, title }: ExpiryNotice,
  { osascriptPath = DEFAULT_OSASCRIPT_PATH }: PostNotificationOptions = {},
): Promise<void> {
  return new Promise((resolve, reject) => {
    void execFile(osascriptPath, ['-e', NOTIFY_SCRIPT, title, body], (error, _stdout, stderr) => {
      if (error === null) {
        resolve();
        return;
      }

      const detail = stderr.trim();
      reject(new Error(`osascript could not post the notification: ${detail === '' ? error.message : detail}`));
    });
  });
}

/** Where `postNotification` finds `osascript`. */
export interface PostNotificationOptions {
  readonly osascriptPath?: string;
}

// region | Helpers

/** The absolute path of `osascript`, so that the agent's `PATH` does not decide which program runs. */
const DEFAULT_OSASCRIPT_PATH = '/usr/bin/osascript';

const NOTIFY_SCRIPT = 'on run argv\n  display notification (item 2 of argv) with title (item 1 of argv)\nend run';

// endregion | Helpers
