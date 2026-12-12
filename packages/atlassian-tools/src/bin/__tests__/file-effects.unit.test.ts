import fs from 'node:fs';
import path from 'node:path';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { readTextFileIfExists, writeTextFile } from '../file-effects.ts';

describe(readTextFileIfExists, () => {
  it('returns the text of a file', () => {
    using tree = createTempTree({ 'ledger.json': '{}' });

    expect(readTextFileIfExists(path.join(tree.dir, 'ledger.json'))).toBe('{}');
  });

  it('returns undefined when nothing exists at the path', () => {
    using tree = createTempTree({});

    expect(readTextFileIfExists(path.join(tree.dir, 'missing/ledger.json'))).toBeUndefined();
  });

  it('throws when a directory is at the path', () => {
    using tree = createTempTree({ 'ledger.json/.keep': '' });

    expect(() => readTextFileIfExists(path.join(tree.dir, 'ledger.json'))).toThrow(/EISDIR/);
  });
});

describe(writeTextFile, () => {
  it('creates the parent directory and leaves only the target behind', () => {
    using tree = createTempTree({});
    const filePath = path.join(tree.dir, 'config/thor-jira/ledger.json');

    writeTextFile(filePath, 'text');

    expect(fs.readFileSync(filePath, 'utf8')).toBe('text');
    expect(fs.readdirSync(path.dirname(filePath))).toStrictEqual(['ledger.json']);
  });

  it('replaces an existing file', () => {
    using tree = createTempTree({ 'ledger.json': 'old' });
    const filePath = path.join(tree.dir, 'ledger.json');

    writeTextFile(filePath, 'new');

    expect(fs.readFileSync(filePath, 'utf8')).toBe('new');
  });

  it('removes the temporary file when the rename fails', () => {
    // A non-empty directory at the target makes the rename fail after the temporary file is written.
    using tree = createTempTree({ 'ledger.json/.keep': '' });

    expect(() => writeTextFile(path.join(tree.dir, 'ledger.json'), 'text')).toThrow(/ledger\.json/);
    expect(fs.readdirSync(tree.dir)).toStrictEqual(['ledger.json']);
  });
});
