import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { DEFAULT_LEAD_DAYS, readUserConfig, USER_CONFIG_PATH, type UserConfigResult } from '../readUserConfig.ts';

describe(readUserConfig, () => {
  it('selects the keychain when the default file is missing', () => {
    using home = createTempTree({ '.keep': '' });

    expect(readUserConfig({ configPath: undefined, homeDir: home.dir })).toStrictEqual({
      ok: true,
      config: { backend: 'keychain', vault: undefined, leadDays: 14 },
      path: home.resolve(USER_CONFIG_PATH),
    });
  });

  it.each([
    ['an empty file', ''],
    ['an empty 1password section', '1password:\n'],
  ])('selects the keychain for %s', (_label, content) => {
    expect(readDefault(content)).toMatchObject({
      ok: true,
      config: { backend: 'keychain', vault: undefined, leadDays: 14 },
    });
  });

  it('reads the backend and the vault', () => {
    expect(readDefault('backend: 1password\n1password:\n  vault: thor-secret\n')).toMatchObject({
      ok: true,
      config: { backend: '1password', vault: 'thor-secret', leadDays: 14 },
    });
  });

  it('reads a vault beside the keychain backend, which --backend can then select', () => {
    expect(readDefault('backend: keychain\n1password:\n  vault: thor-secret\n')).toMatchObject({
      ok: true,
      config: { backend: 'keychain', vault: 'thor-secret', leadDays: 14 },
    });
  });

  it.each([
    ['an empty expiry-check section', 'expiry-check:\n'],
    ['an empty lead time', 'expiry-check:\n  lead-days:\n'],
  ])('takes the default lead time for %s', (_label, content) => {
    expect(readDefault(content)).toMatchObject({ ok: true, config: { leadDays: DEFAULT_LEAD_DAYS } });
  });

  it('reads the lead time', () => {
    expect(readDefault('expiry-check:\n  lead-days: 30\n')).toMatchObject({ ok: true, config: { leadDays: 30 } });
  });

  it('reads the file that configPath names in place of the default one', () => {
    using home = createTempTree({
      [USER_CONFIG_PATH]: 'backend: keychain\n',
      'other.yaml': 'backend: 1password\n1password:\n  vault: elsewhere\n',
    });

    expect(readUserConfig({ configPath: home.resolve('other.yaml'), homeDir: home.dir })).toStrictEqual({
      ok: true,
      config: { backend: '1password', vault: 'elsewhere', leadDays: 14 },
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
    ['a top-level unknown key', 'vault: x\n', 'unknown key "vault"; the keys are 1password, backend, and expiry-check'],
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
    ['an expiry-check section that is not a mapping', 'expiry-check: 7\n', 'expiry-check must be a mapping'],
    [
      'an unknown key of expiry-check',
      'expiry-check:\n  lead: 7\n',
      'unknown key "expiry-check.lead"; the key is lead-days',
    ],
    ...['"14"', '14.5', '0', '-3', 'soon'].map((value) => [
      `a lead time of ${value}`,
      `expiry-check:\n  lead-days: ${value}\n`,
      'expiry-check.lead-days must be a whole number of days, 1 or more',
    ]),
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
