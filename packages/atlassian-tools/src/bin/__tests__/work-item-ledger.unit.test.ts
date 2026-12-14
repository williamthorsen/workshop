import { describe, expect, it } from 'vitest';

import { createRunHarness } from '../test-utils/createRunHarness.ts';
import { readLedger, resolveLedgerPath, writeLedger } from '../work-item-ledger.ts';

const LEDGER_FILE = '/home/.config/thor-jira/work-item-repos.json';

describe(resolveLedgerPath, () => {
  it('places the ledger under the home directory', () => {
    expect(resolveLedgerPath({ homeDir: () => '/home' })).toBe(LEDGER_FILE);
  });
});

describe(readLedger, () => {
  it.each([
    ['missing', {}],
    ['empty', { [LEDGER_FILE]: '' }],
    ['blank', { [LEDGER_FILE]: ' \n' }],
  ])('reads a %s ledger as empty', (_label, files: Record<string, string>) => {
    expect(readLedger(createRunHarness({ files }).effects).size).toBe(0);
  });

  it('reads the repos recorded for each key', () => {
    const text = JSON.stringify({ version: 1, workItems: { 'PROJ-1': ['workshop', 'toolbelt'] } });

    expect(readLedger(createRunHarness({ files: { [LEDGER_FILE]: text } }).effects)).toStrictEqual(
      new Map([['PROJ-1', ['workshop', 'toolbelt']]]),
    );
  });

  it('reads a recorded repo URL as its last path segment, and drops a key without any repo name', () => {
    const text = JSON.stringify({
      version: 1,
      workItems: { 'PROJ-1': ['https://bitbucket.org/acme/workshop.git', 'workshop'], 'PROJ-2': ['/'] },
    });

    expect(readLedger(createRunHarness({ files: { [LEDGER_FILE]: text } }).effects)).toStrictEqual(
      new Map([['PROJ-1', ['workshop']]]),
    );
  });

  it.each([
    ['is not JSON', '{', `${LEDGER_FILE} is not valid JSON`],
    ['is not an object', '[]', `${LEDGER_FILE} is not a JSON object.`],
    ['has another version', '{"version":2,"workItems":{}}', `${LEDGER_FILE} has version 2; expected 1.`],
    ['lacks workItems', '{"version":1}', `${LEDGER_FILE} does not contain a \`workItems\` object.`],
    [
      'has an entry that is not an array of names',
      '{"version":1,"workItems":{"PROJ-1":"workshop"}}',
      `${LEDGER_FILE}: the entry for PROJ-1 is not an array of repo names.`,
    ],
  ])('refuses a ledger that %s, naming the file', (_label, text, message) => {
    const { effects } = createRunHarness({ files: { [LEDGER_FILE]: text } });

    expect(() => readLedger(effects)).toThrow(message);
  });
});

describe(writeLedger, () => {
  it('writes a ledger that reads back equal, with its keys in numeric order', () => {
    const harness = createRunHarness();
    const ledger = new Map([
      ['PROJ-10', ['toolbelt']],
      ['PROJ-9', ['workshop']],
    ]);

    writeLedger(harness.effects, ledger);

    expect(harness.readFile(LEDGER_FILE)).toBe(
      `${JSON.stringify({ version: 1, workItems: { 'PROJ-9': ['workshop'], 'PROJ-10': ['toolbelt'] } }, undefined, 2)}\n`,
    );
    expect(readLedger(harness.effects)).toStrictEqual(ledger);
  });
});
