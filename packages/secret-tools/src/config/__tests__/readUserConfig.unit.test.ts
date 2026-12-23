import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { readUserConfig, USER_CONFIG_PATH, type UserConfigResult } from '../readUserConfig.ts';

describe(readUserConfig, () => {
  it('selects the keychain when the default file is missing', () => {
    using home = createTempTree({ '.keep': '' });

    expect(readUserConfig({ configPath: undefined, homeDir: home.dir })).toStrictEqual({
      ok: true,
      config: { backend: 'keychain', vault: undefined },
      path: home.resolve(USER_CONFIG_PATH),
    });
  });

  it.each([
    ['an empty file', ''],
    ['an empty 1password section', '1password:\n'],
  ])('selects the keychain for %s', (_label, content) => {
    expect(readDefault(content)).toMatchObject({ ok: true, config: { backend: 'keychain', vault: undefined } });
  });

  it('reads the backend and the vault', () => {
    expect(readDefault('backend: 1password\n1password:\n  vault: thor-secret\n')).toMatchObject({
      ok: true,
      config: { backend: '1password', vault: 'thor-secret' },
    });
  });

  it('reads a vault beside the keychain backend, which --backend can then select', () => {
    expect(readDefault('backend: keychain\n1password:\n  vault: thor-secret\n')).toMatchObject({
      ok: true,
      config: { backend: 'keychain', vault: 'thor-secret' },
    });
  });

  it('reads the file that configPath names in place of the default one', () => {
    using home = createTempTree({
      [USER_CONFIG_PATH]: 'backend: keychain\n',
      'other.yaml': 'backend: 1password\n1password:\n  vault: elsewhere\n',
    });

    expect(readUserConfig({ configPath: home.resolve('other.yaml'), homeDir: home.dir })).toStrictEqual({
      ok: true,
      config: { backend: '1password', vault: 'elsewhere' },
      path: home.resolve('other.yaml'),
    });
  });

  it('fails on a named file that is missing, naming the file', () => {
    using home = createTempTree({ '.keep': '' });
    const configPath = home.resolve('absent.yaml');

    expect(readUserConfig({ configPath, homeDir: home.dir })).toStrictEqual({
      ok: false,
      message: `${configPath}: not found`,
    });
  });

  it.each([
    ['a top-level unknown key', 'vault: x\n', 'unknown key "vault"; the keys are 1password and backend'],
    ['an unknown key of 1password', '1password:\n  token: x\n', 'unknown key "1password.token"; the key is vault'],
    ['an unknown backend', 'backend: bitwarden\n', 'backend must be 1password or keychain'],
    [
      'a 1password backend without a vault',
      'backend: 1password\n',
      'backend is 1password, which requires 1password.vault',
    ],
    ['an empty vault', '1password:\n  vault: ""\n', '1password.vault must be a non-empty string'],
    ['a vault that is not a string', '1password:\n  vault: 7\n', '1password.vault must be a non-empty string'],
    ['a 1password section that is not a mapping', '1password: x\n', '1password must be a mapping'],
    ['a document that is not a mapping', '- backend\n', 'must be a mapping'],
  ])('fails on %s, naming the file', (_label, content, problem) => {
    using home = createTempTree({ [USER_CONFIG_PATH]: content });

    expect(readUserConfig({ configPath: undefined, homeDir: home.dir })).toStrictEqual({
      ok: false,
      message: `${home.resolve(USER_CONFIG_PATH)}: ${problem}`,
    });
  });

  it('fails on a file that is not YAML', () => {
    const result = readDefault('backend: [\n');

    expect(result.ok).toBe(false);
    expect(result).toHaveProperty('message', expect.stringContaining('cannot be read as YAML'));
  });
});

// region | Helpers

/** Reads a default config file that has the given content. */
function readDefault(content: string): UserConfigResult {
  using home = createTempTree({ [USER_CONFIG_PATH]: content });

  return readUserConfig({ configPath: undefined, homeDir: home.dir });
}

// endregion | Helpers
