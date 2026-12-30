import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

const WRAPPER_ENTRY = 'bin/memex-ingest.js';

const PACKAGE_WRAPPER = path.join(import.meta.dirname, '../../../', WRAPPER_ENTRY);

const STATE = {
  version: 1,
  sources: { mail: { cursor: 'h-1', watermark: { time: '2026-12-02T10:00:00Z', items: [] }, 'read-at': null } },
};

describe('memex-ingest binary', () => {
  it("prints the state's sources under state show --json", () => {
    using tree = createTempTree({ 'store.yaml': '', 'ingest/state.json': JSON.stringify(STATE) });

    const { status, stdout } = runBinary(PACKAGE_WRAPPER, ['state', 'show', '--json'], tree.dir);

    expect(status).toBe(0);
    expect(JSON.parse(stdout)).toStrictEqual({
      sources: [{ id: 'mail', cursor: 'h-1', watermark: STATE.sources.mail.watermark, readAt: null }],
    });
  });

  it("reads the judge's model from the config before run reads the feed, and leaves the state unchanged", () => {
    const config = 'start: 2026-12-01T00:00:00Z\nbudget: 1\njudge: { model: "" }\n';
    using tree = createTempTree({ 'store.yaml': '', 'ingest/config.yaml': config });

    const { status, stderr } = runBinary(PACKAGE_WRAPPER, ['run', '--feed', '-'], tree.dir);

    expect(status).toBe(1);
    expect(stderr).toMatch(/config\.yaml is invalid:\n {2}\/judge\/model/);
    expect(fs.readdirSync(path.join(tree.dir, 'ingest'))).toStrictEqual(['config.yaml']);
  });

  it('if the build output is absent, names the command that produces it', () => {
    using tree = createTempTree({ [WRAPPER_ENTRY]: fs.readFileSync(PACKAGE_WRAPPER, 'utf8') });

    const { status, stderr } = runBinary(tree.resolve(WRAPPER_ENTRY), [], tree.dir);

    expect(status).toBe(1);
    expect(stderr).toMatch(/build output not found.*nmr build/);
  });
});

// region | Helpers

/** Runs a wrapper with arguments in a directory, with an empty stdin, returning its exit status and streams. */
function runBinary(wrapper: string, args: readonly string[], cwd: string) {
  const { status, stderr, stdout } = spawnSync(process.execPath, [wrapper, ...args], {
    cwd,
    encoding: 'utf8',
    input: '',
  });
  return { status, stderr, stdout };
}

// endregion | Helpers
