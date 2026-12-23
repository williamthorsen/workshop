import { renderPlist } from '@williamthorsen/launchd-agent';
import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { readPlistProgram } from '../readPlistProgram.ts';

describe(readPlistProgram, () => {
  it('reads the program arguments of a plist that launchd-agent renders', async () => {
    const programArguments = ['/usr/local/bin/node', '/opt/thor secret/bin/thor-secret.js', 'expiry-check', 'run'];
    using tree = createTempTree({
      'agent.plist': renderPlist({
        label: 'dev.example.check',
        logDir: '/tmp/logs',
        programArguments,
        trigger: { startCalendarInterval: { hour: 9, minute: 0 } },
      }),
    });

    await expect(readPlistProgram(tree.resolve('agent.plist'))).resolves.toStrictEqual(programArguments);
  });

  it('returns undefined for a plist that does not exist', async () => {
    using tree = createTempTree({ '.keep': '' });

    await expect(readPlistProgram(tree.resolve('absent.plist'))).resolves.toBeUndefined();
  });

  it('rejects a file that plutil cannot read', async () => {
    using tree = createTempTree({ 'broken.plist': 'not a plist' });

    await expect(readPlistProgram(tree.resolve('broken.plist'))).rejects.toThrow('plutil could not read');
  });
});
