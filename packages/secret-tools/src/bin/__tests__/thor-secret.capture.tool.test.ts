import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { afterEach, describe, expect, it } from 'vitest';

import { buildPageScripts } from '../../capture/buildPageScripts.ts';
import { type FakeDevTools, startFakeDevTools } from '../../portable/test-utils/startFakeDevTools.ts';
import { canCreateKeychain, createTempKeychain } from '../../test-utils/createTempKeychain.ts';

const ENTRY_POINT = path.join(import.meta.dirname, '../thor-secret.ts');
const SELECTORS = { clickSelector: '[data-testid="submitLabel"]', valueSelector: '[data-testid="apiTokenField"]' };
const SERVICE = 'thor-secret-capture-test';
const VALUE = 'ATATT3xFfGF0-tool-test-token-value';

const runFile = promisify(execFile);
const started: FakeDevTools[] = [];

describe.skipIf(!canCreateKeychain)('thor-secret capture', () => {
  afterEach(async () => {
    await Promise.all(started.splice(0).map((fake) => fake.close()));
  });

  it('stores the value that the page shows and never prints it', async () => {
    using keychain = createTempKeychain();
    const fake = await startIssuerPage(VALUE);

    const result = await runCli(['capture', SERVICE, ...buildArgs(fake, keychain.path)]);

    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/^thor-secret capture: stored "thor-secret-capture-test" \(sha256:[0-9a-f]{16}\)/);
    expect(`${result.stdout}${result.stderr}`).not.toContain(VALUE);
    expect(fake.methods).toContain('Page.reload');

    const read = await runCli(['get', SERVICE, '--keychain', keychain.path]);

    expect(read.stdout).toBe(`${VALUE}\n`);
  });

  it('keeps the page when the keychain refuses the value, and never prints it', async () => {
    using keychain = createTempKeychain();
    const oversized = `ATATT${'x'.repeat(5000)}`;
    const fake = await startIssuerPage(oversized);

    const result = await runCli(['capture', SERVICE, ...buildArgs(fake, keychain.path)]);

    expect(result.status).toBe(3);
    expect(result.stderr).toContain('the token was created and not stored');
    expect(`${result.stdout}${result.stderr}`).not.toContain(oversized.slice(0, 40));
    expect(fake.methods).not.toContain('Page.reload');
  });

  it('leaves the page as it is when the value does not appear, and stores nothing', async () => {
    using keychain = createTempKeychain();
    const fake = await startIssuerPage(undefined);

    const result = await runCli(['capture', SERVICE, ...buildArgs(fake, keychain.path), '--timeout', '0.2']);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('the value was not read');
    expect(fake.methods).not.toContain('Page.reload');

    const has = await runCli(['has', SERVICE, '--keychain', keychain.path]);

    expect(has.status).toBe(1);
  });
});

// region | Helpers

/** Builds the options that point `capture` at the fake page and the scratch keychain. */
function buildArgs(fake: FakeDevTools, keychainPath: string): string[] {
  return [
    '--endpoint',
    fake.endpoint,
    '--click-selector',
    SELECTORS.clickSelector,
    '--value-selector',
    SELECTORS.valueSelector,
    '--keychain',
    keychainPath,
  ];
}

/** Returns whether an error is a child's nonzero exit, with what it wrote. */
function isExecFailure(error: unknown): error is { code: number; stderr: string; stdout: string } {
  return (
    error instanceof Error &&
    'code' in error &&
    typeof error.code === 'number' &&
    'stderr' in error &&
    typeof error.stderr === 'string' &&
    'stdout' in error &&
    typeof error.stdout === 'string'
  );
}

/**
 * Runs the CLI's TypeScript entry point, whose types node strips, under a home directory of its own and without
 * blocking this process, which serves the fake page.
 */
async function runCli(args: string[]): Promise<{ status: number; stderr: string; stdout: string }> {
  using home = createTempTree({});
  try {
    const { stderr, stdout } = await runFile(process.execPath, [ENTRY_POINT, ...args], {
      encoding: 'utf8',
      env: { ...process.env, HOME: home.dir },
    });
    return { status: 0, stderr, stdout };
  } catch (error) {
    if (!isExecFailure(error)) throw error;

    return { status: error.code, stderr: error.stderr, stdout: error.stdout };
  }
}

/**
 * Starts a fake issuer page whose click creates a token: it shows the value after the click, until a reload, or never
 * shows one when the value is undefined.
 */
async function startIssuerPage(value: string | undefined): Promise<FakeDevTools> {
  const scripts = buildPageScripts(SELECTORS);
  let clicked = false;
  const fake: FakeDevTools = await startFakeDevTools({
    evaluate: (expression) => {
      if (expression === scripts.countClickTargets) return { value: 1 };
      if (expression === scripts.click) {
        clicked = true;
        return { value: true };
      }
      if (expression.includes('const deadline')) {
        return clicked && value !== undefined ? { value: { found: true, value } } : { value: { found: false } };
      }
      if (expression === scripts.isValueGone) return { value: !clicked || fake.methods.includes('Page.reload') };

      return { exception: 'unexpected expression' };
    },
  });
  started.push(fake);

  return fake;
}

// endregion | Helpers
