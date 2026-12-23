import { chmodSync } from 'node:fs';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { postNotification } from '../postNotification.ts';

describe(postNotification, () => {
  it('passes the title and the body to osascript as arguments of the script', async () => {
    using fake = installFakeOsascript({ exitCode: 0 });
    const notice = { body: `npm-token (7d), "quoted" ' & more`, title: 'thor-secret: 1 secret expires soon' };

    await postNotification(notice, { osascriptPath: fake.path });

    const [flag, script, ...rest] = fake.readArgs();
    expect(flag).toBe('-e');
    expect(script).toContain('on run argv');
    expect(rest).toStrictEqual([notice.title, notice.body]);
  });

  it("rejects with the tool's stderr when it fails", async () => {
    using fake = installFakeOsascript({ exitCode: 1 });

    await expect(postNotification({ body: 'b', title: 't' }, { osascriptPath: fake.path })).rejects.toThrow(
      'osascript could not post the notification: execution error: denied',
    );
  });
});

// region | Helpers

/** Installs a fake `osascript` that records its arguments and exits with the code, printing an error on a failure. */
function installFakeOsascript({ exitCode }: { exitCode: number }): {
  path: string;
  readArgs: () => string[];
  [Symbol.dispose]: () => void;
} {
  const tree = createTempTree({
    'args.json': '[]',
    osascript: String.raw`#!${process.execPath}
const fs = require('node:fs');
fs.writeFileSync(__dirname + '/args.json', JSON.stringify(process.argv.slice(2)));
if (${exitCode} !== 0) process.stderr.write('execution error: denied\n');
process.exitCode = ${exitCode};
`,
  });
  chmodSync(tree.resolve('osascript'), 0o755);

  return {
    path: tree.resolve('osascript'),
    readArgs: () => {
      const parsed: unknown = JSON.parse(tree.read('args.json'));
      return Array.isArray(parsed) ? parsed.map(String) : [];
    },
    [Symbol.dispose]: () => tree[Symbol.dispose](),
  };
}

// endregion | Helpers
