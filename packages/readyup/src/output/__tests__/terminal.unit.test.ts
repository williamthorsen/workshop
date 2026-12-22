import { silenceConsole } from '@williamthorsen/toolbelt.vitest';
import { listConsoleLines } from '@williamthorsen/toolbelt.vitest/candidate';
import { describe, expect, it } from 'vitest';

import { richFormatter } from '../../layout/formatter.ts';
import type { WriteResult } from '../../portable/writeFileWithCheck.ts';
import { BOX_LIGHT_HORIZONTAL, MIDDLE_DOT, VARIATION_SELECTOR_16, WARNING_SIGN } from '../../test-utils/glyphs.ts';
import { printStep, reportWriteResult } from '../terminal.ts';

const SKIPPED = richFormatter.tokens.skippedOptional.text;
const WARNED = richFormatter.tokens.failedWarn.text;
const WRITTEN = richFormatter.tokens.written.text;
const FAILED = richFormatter.tokens.failedError.text;

const PATH = '.config/readyup.config.ts';

describe(printStep, () => {
  it('renders a step label as a section heading, separated from what precedes it', () => {
    using silent = silenceConsole(['info']);

    printStep('Scaffolding config');

    expect(silent.info).toHaveBeenCalledWith(`\n${BOX_LIGHT_HORIZONTAL}${BOX_LIGHT_HORIZONTAL} Scaffolding config`);
  });

  it('omits the arrow-prefixed step grammar', () => {
    using silent = silenceConsole(['info']);

    printStep('Next steps');

    expect(silent.info).not.toHaveBeenCalledWith(expect.stringContaining('> Next steps'));
  });
});

describe(reportWriteResult, () => {
  describe.each([
    ['created', { outcome: 'created' as const }, `${WRITTEN} ${PATH} ${MIDDLE_DOT} created`],
    ['overwrote', { outcome: 'overwritten' as const }, `${WRITTEN} ${PATH} ${MIDDLE_DOT} overwrote`],
    ['up to date', { outcome: 'up-to-date' as const }, `${SKIPPED} ${PATH} ${MIDDLE_DOT} up to date`],
    ['already exists', { outcome: 'skipped' as const }, `${SKIPPED} ${PATH} ${MIDDLE_DOT} already exists`],
  ])('%s', (_case, overrides, expected) => {
    it('renders the ratified token with the outcome as inline detail', () => {
      using silent = silenceConsole(['error', 'info']);

      reportWriteResult(makeResult(overrides), false);

      expect(silent.info).toHaveBeenCalledWith(expected);
    });

    it('writes to stdout', () => {
      using silent = silenceConsole(['error', 'info']);

      reportWriteResult(makeResult(overrides), false);

      expect(silent.error).not.toHaveBeenCalled();
    });
  });

  describe.each([
    ['created', { outcome: 'created' as const }, 'would create'],
    ['overwritten', { outcome: 'overwritten' as const }, 'would overwrite'],
  ])('%s under dry run', (_case, overrides, expected) => {
    it('states what would happen rather than what did', () => {
      using silent = silenceConsole(['error', 'info']);

      reportWriteResult(makeResult(overrides), true);

      expect(silent.info).toHaveBeenCalledWith(`${WRITTEN} ${PATH} ${MIDDLE_DOT} ${expected}`);
    });
  });

  describe('unreadable for comparison', () => {
    const result = makeResult({ outcome: 'skipped', error: 'EACCES' });

    it('warns rather than reporting a benign skip', () => {
      using silent = silenceConsole(['error', 'info']);

      reportWriteResult(result, false);

      expect(silent.info).toHaveBeenCalledWith(`${WARNED} ${PATH}\n   could not read for comparison: EACCES`);
    });

    it('puts the reason in a block rather than inline', () => {
      using silent = silenceConsole(['error', 'info']);

      reportWriteResult(result, false);

      expect(silent.info).not.toHaveBeenCalledWith(expect.stringContaining(`${PATH} ${MIDDLE_DOT}`));
    });
  });

  describe('failed', () => {
    it('renders a claim with the cause in a block beneath', () => {
      using silent = silenceConsole(['error', 'info']);

      reportWriteResult(makeResult({ outcome: 'failed', error: 'ENOSPC' }), false);

      expect(silent.error).toHaveBeenCalledWith(`${FAILED} ${PATH}\n   failed to write: ENOSPC`);
    });

    it('states the failure without a cause when none was captured', () => {
      using silent = silenceConsole(['error', 'info']);

      reportWriteResult(makeResult({ outcome: 'failed' }), false);

      expect(silent.error).toHaveBeenCalledWith(`${FAILED} ${PATH}\n   failed to write`);
    });

    it('writes to stderr so that a caller redirecting stdout still sees it', () => {
      using silent = silenceConsole(['error', 'info']);

      reportWriteResult(makeResult({ outcome: 'failed', error: 'ENOSPC' }), false);

      expect(silent.info).not.toHaveBeenCalled();
    });
  });

  it.each([WARNING_SIGN, VARIATION_SELECTOR_16])('renders no %s for any outcome', (retired) => {
    using silent = silenceConsole(['error', 'info']);

    const outcomes: WriteResult[] = [
      makeResult({ outcome: 'created' }),
      makeResult({ outcome: 'overwritten' }),
      makeResult({ outcome: 'up-to-date' }),
      makeResult({ outcome: 'skipped' }),
      makeResult({ outcome: 'skipped', error: 'EACCES' }),
      makeResult({ outcome: 'failed', error: 'ENOSPC' }),
    ];

    for (const result of outcomes) {
      reportWriteResult(result, false);
    }

    const written = [...listConsoleLines(silent.info), ...listConsoleLines(silent.error)].join('\n');
    expect(written).not.toContain(retired);
  });
});

// region | Helpers
function makeResult(overrides: Partial<WriteResult> = {}): WriteResult {
  return { filePath: PATH, outcome: 'created', ...overrides };
}
// endregion | Helpers
