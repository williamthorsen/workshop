import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { AGENT_LABEL, buildAgentSpec } from '../buildAgentSpec.ts';

const NODE_PATH = '/Users/me/.asdf/installs/nodejs/24.18.0/bin/node';

describe(buildAgentSpec, () => {
  it('runs a launcher directly, at 09:00 daily, with the Node directory first on PATH', () => {
    const spec = buildAgentSpec({
      configPath: undefined,
      homeDir: '/Users/me',
      homebrewBin: '/opt/homebrew/bin',
      nodePath: NODE_PATH,
      program: { kind: 'shim', path: '/Users/me/Library/pnpm/bin/thor-secret' },
    });

    expect(spec).toStrictEqual({
      environment: {
        PATH: '/Users/me/.asdf/installs/nodejs/24.18.0/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin',
      },
      label: AGENT_LABEL,
      logDir: '/Users/me/Library/Logs/thor-secret',
      programArguments: ['/Users/me/Library/pnpm/bin/thor-secret', 'expiry-check', 'run'],
      trigger: { startCalendarInterval: { hour: 9, minute: 0 } },
    });
  });

  it('runs a script through Node, and passes on the config as an absolute path', () => {
    const spec = buildAgentSpec({
      configPath: 'config.yaml',
      homeDir: '/Users/me',
      homebrewBin: undefined,
      nodePath: NODE_PATH,
      program: { kind: 'script', path: '/repo/packages/secret-tools/bin/thor-secret.js' },
    });

    expect(spec.programArguments).toStrictEqual([
      NODE_PATH,
      '/repo/packages/secret-tools/bin/thor-secret.js',
      'expiry-check',
      'run',
      '--config',
      path.resolve('config.yaml'),
    ]);
    expect(spec.environment).toStrictEqual({
      PATH: '/Users/me/.asdf/installs/nodejs/24.18.0/bin:/usr/bin:/bin:/usr/sbin:/sbin',
    });
  });
});
