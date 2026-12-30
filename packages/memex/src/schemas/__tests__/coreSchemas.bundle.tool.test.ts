import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { build } from 'esbuild';
import { afterEach, describe, expect, it } from 'vitest';

const MEMEX_ENTRY = path.join(import.meta.dirname, '..', '..', 'index.ts');

const MANIFEST = [
  'spec-version: 1',
  'id: bundle-store',
  'title: Bundle store',
  'scope: Records written by a bundled consumer.',
  'visibility: private',
  'record-types:',
  '  document: {}',
  '',
].join('\n');

const CONSUMER_SOURCE = `
import { createRecord, openStores } from ${JSON.stringify(MEMEX_ENTRY)};

const root = process.argv[2];
const before = (await openStores([root])).list().map((record) => record.fields.title);
const written = await createRecord(root, { fields: { 'record-type': 'document', kind: 'memo', title: 'Second memo' } });
const after = (await openStores([root])).list().map((record) => record.fields.title).sort();
process.stdout.write(JSON.stringify({ before, ok: written.ok, after }));
`;

const SEED_RECORD = [
  '---',
  'id: 01JF8Z9K2P4R6S8T0V2X4Z6B8D',
  'record-type: document',
  'kind: memo',
  'title: First memo',
  "created-at: '2026-12-28T15:04:06Z'",
  '---',
  '',
].join('\n');

// Defines `require` for the CommonJS dependencies that esbuild bundles into ESM output, as a consumer's bundle does.
const REQUIRE_BANNER = "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);";

const directories: string[] = [];

describe('a single-file bundle of a memex consumer', () => {
  afterEach(() => {
    for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true });
  });

  it('opens, lists, and writes a store from a directory without any package.json above it', async () => {
    const sourceDirectory = makeTempDirectory('memex-bundle-source-');
    const runDirectory = makeTempDirectory('memex-bundle-run-');
    const storeDirectory = path.join(runDirectory, 'store');
    fs.mkdirSync(path.join(storeDirectory, 'records', 'document'), { recursive: true });
    fs.writeFileSync(path.join(storeDirectory, 'store.yaml'), MANIFEST);
    fs.writeFileSync(
      path.join(storeDirectory, 'records', 'document', 'first-memo--01JF8Z9K2P4R6S8T0V2X4Z6B8D.md'),
      SEED_RECORD,
    );
    const entry = path.join(sourceDirectory, 'consumer.ts');
    fs.writeFileSync(entry, CONSUMER_SOURCE);
    const bundle = path.join(runDirectory, 'consumer.mjs');
    await build({
      entryPoints: [entry],
      outfile: bundle,
      bundle: true,
      platform: 'node',
      format: 'esm',
      banner: { js: REQUIRE_BANNER },
      logLevel: 'silent',
    });
    // Without this precondition, a tmpdir inside a package would let the bundle find that package's root and pass.
    expect(findPackageJsonAbove(runDirectory)).toBeUndefined();

    const { status, stdout, stderr } = spawnSync(process.execPath, [bundle, storeDirectory], {
      cwd: runDirectory,
      encoding: 'utf8',
    });

    expect(stderr).toBe('');
    expect(status).toBe(0);
    expect(JSON.parse(stdout)).toStrictEqual({
      before: ['First memo'],
      ok: true,
      after: ['First memo', 'Second memo'],
    });
  });
});

// region | Helpers

/** Returns the nearest `package.json` at or above the given directory, if any. */
function findPackageJsonAbove(directory: string): string | undefined {
  for (let current = directory; ; current = path.dirname(current)) {
    const candidate = path.join(current, 'package.json');
    if (fs.existsSync(candidate)) return candidate;
    if (path.dirname(current) === current) return undefined;
  }
}

/** Creates a tmpdir with the given prefix, resolved through symlinks, and registers it for removal after the test. */
function makeTempDirectory(prefix: string): string {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  directories.push(directory);
  return directory;
}

// endregion | Helpers
