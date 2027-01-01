import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it, onTestFinished } from 'vitest';

import { DEFAULT_CONFIG, readConfig, resolveConfigPath } from '../read-config.ts';

describe(readConfig, () => {
  it('applies every default when the file is missing', () => {
    const configPath = path.join(makeTempDir(), 'config.yaml');

    expect(readConfig(configPath)).toStrictEqual({ ok: true, config: DEFAULT_CONFIG });
  });

  it('applies every default when the file is empty', () => {
    const configPath = writeConfig('');

    expect(readConfig(configPath)).toStrictEqual({ ok: true, config: DEFAULT_CONFIG });
  });

  it('reads every key', () => {
    const configPath = writeConfig(
      'model: openjev-mlx-4bit\nport: 9000\nmemory-ceiling-gib: 30\ncache-limit-gib: 3\nmax-state-chars: 8000\n',
    );

    expect(readConfig(configPath)).toStrictEqual({
      ok: true,
      config: { model: 'openjev-mlx-4bit', port: 9000, memoryCeilingGib: 30, cacheLimitGib: 3, maxStateChars: 8000 },
    });
  });

  it.each([
    ['threshold: 0.05', 'unknown key "threshold"'],
    ['model: clef-flash', 'model must be one of openjev-mlx-4bit'],
    ['port: 80', 'port must be an integer from 1024 to 65535'],
    ['port: 8765.5', 'port must be an integer from 1024 to 65535'],
    ['memory-ceiling-gib: 0', 'memory-ceiling-gib must be a positive number'],
    ['cache-limit-gib: -1', 'cache-limit-gib must be a positive number'],
    ['memory-ceiling-gib: 2', 'cache-limit-gib must be below memory-ceiling-gib'],
    ['max-state-chars: 100.5', 'max-state-chars must be a positive integer'],
    ['- model', 'must be a mapping'],
    ['model: [', 'cannot be read as YAML'],
  ])('rejects `%s`', (content, problem) => {
    const configPath = writeConfig(content);

    const result = readConfig(configPath);

    expect(result).toMatchObject({ ok: false, message: expect.stringContaining(`${configPath}: ${problem}`) });
  });
});

describe(resolveConfigPath, () => {
  it('honours XDG_CONFIG_HOME', () => {
    expect(resolveConfigPath({ XDG_CONFIG_HOME: '/xdg' }, '/home/u')).toBe('/xdg/decision-tools/config.yaml');
  });

  it('defaults to ~/.config', () => {
    expect(resolveConfigPath({}, '/home/u')).toBe('/home/u/.config/decision-tools/config.yaml');
  });
});

// region | Helpers

/** Creates a temporary directory that is removed when the test finishes. */
function makeTempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'read-config-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Writes a config file with `content` into a temporary directory and returns its path. */
function writeConfig(content: string): string {
  const configPath = path.join(makeTempDir(), 'config.yaml');
  writeFileSync(configPath, content);
  return configPath;
}

// endregion | Helpers
