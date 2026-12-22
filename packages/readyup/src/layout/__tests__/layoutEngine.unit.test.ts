import { describe, expect, it } from 'vitest';

import { BOX_HEAVY_HORIZONTAL, BOX_LIGHT_HORIZONTAL, EM_DASH, ESC, MIDDLE_DOT } from '../../test-utils/glyphs.ts';
import { plainFormatter, richColorFormatter, richFormatter, TOKEN_NAMES, type TokenName } from '../formatter.ts';
import { createLayoutEngine, resolveWorstToken, type SummaryRow } from '../layoutEngine.ts';
import { stripEscapes } from '../test-utils/stripEscapes.ts';
import { makeCounts, makeRow } from '../test-utils/summary-fixtures.ts';

/** Tokens naming a check that did not run. */
const SKIPPED_TOKENS: TokenName[] = ['blockedPrecondition', 'skippedOptional'];

/** Columns that the engine reserves for a rich token: its two cells and the space after them. */
const RICH_GUTTER = 3;

const engine = createLayoutEngine(richFormatter);

const PASSED = richFormatter.tokens.passed.text;
const FAILED_ERROR = richFormatter.tokens.failedError.text;
const SKIPPED = richFormatter.tokens.skippedOptional.text;

describe('formatCheckLine', () => {
  it('leads with the token and pads to the gutter', () => {
    expect(engine.formatCheckLine({ token: 'passed', name: 'lockfile' })).toBe(`${PASSED} lockfile`);
  });

  it('separates an inline detail with a middle dot', () => {
    const line = engine.formatCheckLine({ token: 'passed', name: 'lockfile', detail: 'up to date' });

    expect(line).toBe(`${PASSED} lockfile ${MIDDLE_DOT} up to date`);
  });

  it('brackets progress rather than using a second separator for it', () => {
    const line = engine.formatCheckLine({ token: 'passed', name: 'suite', progress: '7 of 10' });

    expect(line).toBe(`${PASSED} suite [7 of 10]`);
  });

  it('brackets a check id ahead of the progress, so that identity reads before quantity', () => {
    const line = engine.formatCheckLine({
      token: 'failedError',
      name: 'suite',
      checkId: 'toolbelt.errors/no-instanceof-error',
      progress: '7 of 10',
    });

    expect(line).toBe(`${FAILED_ERROR} suite [toolbelt.errors/no-instanceof-error] [7 of 10]`);
  });

  it('renders exactly one separator when both detail and progress are present', () => {
    const line = engine.formatCheckLine({
      token: 'failedError',
      name: 'suite',
      detail: 'three specs failed',
      progress: '70%',
    });

    expect(line).toBe(`${FAILED_ERROR} suite ${MIDDLE_DOT} three specs failed [70%]`);
    expect(line.match(/\u{00B7}/gu)).toHaveLength(1);
  });

  it('omits the em dash replaced by the middle dot', () => {
    const line = engine.formatCheckLine({ token: 'passed', name: 'lockfile', detail: 'up to date' });

    expect(line).not.toContain(EM_DASH);
  });

  describe('duration', () => {
    it('shows a duration at the floor', () => {
      expect(engine.formatCheckLine({ token: 'passed', name: 'slow', durationMs: 100 })).toBe(`${PASSED} slow (100ms)`);
    });

    it('omits a duration below the floor', () => {
      expect(engine.formatCheckLine({ token: 'passed', name: 'quick', durationMs: 99 })).toBe(`${PASSED} quick`);
    });

    it('omits a duration of zero', () => {
      expect(engine.formatCheckLine({ token: 'passed', name: 'instant', durationMs: 0 })).toBe(`${PASSED} instant`);
    });

    it('rounds a fractional duration', () => {
      expect(engine.formatCheckLine({ token: 'passed', name: 'slow', durationMs: 140.6 })).toContain('(141ms)');
    });

    it.each(SKIPPED_TOKENS)('omits the duration on a %s check however long it took', (token) => {
      expect(engine.formatCheckLine({ token, name: 'skipped', durationMs: 5000 })).not.toContain('ms');
    });

    it('places the duration after detail and progress', () => {
      const line = engine.formatCheckLine({
        token: 'passed',
        name: 'suite',
        detail: 'all green',
        progress: '100%',
        durationMs: 250,
      });

      expect(line).toBe(`${PASSED} suite ${MIDDLE_DOT} all green [100%] (250ms)`);
    });
  });

  describe('alignment', () => {
    it('starts each nesting level one gutter right of the level above', () => {
      const columns = [0, 1, 2, 3].map((depth) =>
        measureNameColumn(engine.formatCheckLine({ token: 'passed', name: 'check', depth })),
      );

      expect(columns).toStrictEqual([3, 6, 9, 12]);
    });

    it('puts a child token under its parent name at every level', () => {
      for (const depth of [0, 1, 2, 3]) {
        const parent = engine.formatCheckLine({ token: 'passed', name: 'parent', depth });
        const child = engine.formatCheckLine({ token: 'failedError', name: 'child', depth: depth + 1 });

        expect(measureIndent(child)).toBe(measureNameColumn(parent));
      }
    });

    it('puts the name at one column whichever token leads the line', () => {
      const columns = TOKEN_NAMES.map((token) =>
        measureNameColumn(engine.formatCheckLine({ token, name: 'check', depth: 2 })),
      );

      expect(new Set(columns)).toStrictEqual(new Set([RICH_GUTTER * 3]));
    });
  });
});

describe('formatReasonBlock', () => {
  it('returns one line per reason', () => {
    expect(engine.formatReasonBlock(['first', 'second'])).toHaveLength(2);
  });

  it('returns an empty list for no reasons', () => {
    expect(engine.formatReasonBlock([])).toStrictEqual([]);
  });

  it.each([0, 1, 2, 3])('indents a reason to the name column of the check at depth %i', (depth) => {
    const check = engine.formatCheckLine({ token: 'failedError', name: 'deps', depth });
    const [reason] = engine.formatReasonBlock(['lockfile out of date'], depth);

    expect(measureIndent(reason ?? '')).toBe(measureNameColumn(check));
  });

  it('leads with no token, so a reason never reads as a check of its own', () => {
    const [reason] = engine.formatReasonBlock(['lockfile out of date']);

    expect(reason).toBe('   lockfile out of date');
  });

  it('indents every line of a reason with its own line breaks', () => {
    const [reason] = engine.formatReasonBlock(['rebuild failed (first line\nsecond line)']);

    expect(reason).toBe('   rebuild failed (first line\n   second line)');
  });

  it('leaves a blank line within a reason blank, rather than indenting it into whitespace', () => {
    const [reason] = engine.formatReasonBlock(['first line\n\nthird line']);

    expect(reason).toBe('   first line\n\n   third line');
  });
});

describe('formatHeading', () => {
  it('renders a kit heading behind the heavier rule', () => {
    expect(engine.formatHeading('deploy', 'kit')).toBe(`${BOX_HEAVY_HORIZONTAL}${BOX_HEAVY_HORIZONTAL} deploy`);
  });

  it('weights a section heading lighter than a kit heading', () => {
    expect(engine.formatHeading('build', 'section')).toBe(`${BOX_LIGHT_HORIZONTAL}${BOX_LIGHT_HORIZONTAL} build`);
  });

  // Separation belongs to whoever emits the sequence, so two adjacent headings cannot each contribute one.
  it('renders no blank line of its own', () => {
    expect(engine.formatHeading('deploy', 'kit')).not.toContain('\n');
  });

  it('retires the heading grammars that it replaced', () => {
    const rendered = [engine.formatHeading('deploy', 'kit'), engine.formatHeading('build', 'section')].join('\n');

    expect(rendered).not.toContain('===');
    expect(rendered).not.toContain('---');
  });

  it('renders detail behind the separator', () => {
    expect(engine.formatHeading('deploy', 'kit', 'not configured')).toBe(
      `${BOX_HEAVY_HORIZONTAL}${BOX_HEAVY_HORIZONTAL} deploy ${MIDDLE_DOT} not configured`,
    );
  });

  // The separator is the formatter's, so a heading reads the same way a check line does in either style.
  it('takes the detail separator from a glyphless style too', () => {
    const plain = createLayoutEngine(plainFormatter);

    expect(plain.formatHeading('deploy', 'kit', 'not configured')).toBe('== deploy - not configured');
  });

  it('renders no separator without detail', () => {
    expect(engine.formatHeading('deploy', 'kit')).toBe(`${BOX_HEAVY_HORIZONTAL}${BOX_HEAVY_HORIZONTAL} deploy`);
  });
});

describe('formatBreadcrumb', () => {
  it('separates each segment from the next with a spaced separator', () => {
    const rendered = engine.formatBreadcrumb(
      [
        { role: 'sourcePackage', text: '@acme/release-kit@2.1.0' },
        { role: 'kit', text: 'npm-auto-publish' },
        { role: 'checklist', text: 'repo' },
      ],
      'kit',
    );

    expect(rendered).toBe(
      `${BOX_HEAVY_HORIZONTAL}${BOX_HEAVY_HORIZONTAL} 📦 @acme/release-kit@2.1.0 / 📓 npm-auto-publish / 📋 repo`,
    );
  });

  it('renders a lone segment without a separator', () => {
    expect(engine.formatBreadcrumb([{ role: 'checklist', text: 'repo' }], 'kit')).toBe(
      `${BOX_HEAVY_HORIZONTAL}${BOX_HEAVY_HORIZONTAL} 📋 repo`,
    );
  });

  // The spacing is the only segment boundary offered by a glyphless style, and segment texts contain slashes
  // of their own, so a bare separator would leave nothing to read the breadcrumb by.
  it('keeps the separator spaced when a role has no glyph', () => {
    const plain = createLayoutEngine(plainFormatter);
    const rendered = plain.formatBreadcrumb(
      [
        { role: 'sourcePackage', text: '@acme/release-kit@2.1.0' },
        { role: 'kit', text: 'npm-auto-publish' },
      ],
      'kit',
    );

    expect(rendered).toBe('== @acme/release-kit@2.1.0 / npm-auto-publish');
  });

  it('passes detail through to the heading that it builds', () => {
    const rendered = engine.formatBreadcrumb(
      [{ role: 'sourcePackage', text: '@acme/kits@3.1.0' }],
      'kit',
      'not configured',
    );

    expect(rendered).toBe(
      `${BOX_HEAVY_HORIZONTAL}${BOX_HEAVY_HORIZONTAL} 📦 @acme/kits@3.1.0 ${MIDDLE_DOT} not configured`,
    );
  });
});

describe('formatBreadcrumbLabel', () => {
  const segments: SummaryRow['segments'] = [
    { role: 'sourcePackage', text: '@acme/release-kit@2.1.0' },
    { role: 'kit', text: 'npm-auto-publish' },
    { role: 'checklist', text: 'repo' },
  ];

  it('separates the segments as a heading does, with none of their glyphs', () => {
    expect(engine.formatBreadcrumbLabel(segments)).toBe('@acme/release-kit@2.1.0 / npm-auto-publish / repo');
  });

  it('renders a lone segment as its bare text', () => {
    expect(engine.formatBreadcrumbLabel([{ role: 'checklist', text: 'repo' }])).toBe('repo');
  });

  // The label is the heading with the glyphs taken out, so the two cannot drift into naming one thing twice.
  it('renders what the heading renders once the sigil and glyphs are removed', () => {
    const heading = engine.formatBreadcrumb(segments, 'kit');
    const withoutGlyphs = heading.replace(/^\u{2501}\u{2501} /u, '').replaceAll(/\p{Emoji_Presentation} /gu, '');

    expect(engine.formatBreadcrumbLabel(segments)).toBe(withoutGlyphs);
  });
});

describe('formatCounts', () => {
  it('joins non-zero fields with commas in the fixed order', () => {
    const counts = makeCounts({
      passed: 14,
      errors: 1,
      warnings: 1,
      recommendations: 2,
      blocked: 5,
      optional: 2,
      worstSeverity: 'error',
    });

    expect(engine.formatCounts(counts)).toBe('1 error, 1 warning, 2 recommendations, 14 passed, 5 blocked, 2 skipped');
  });

  it('omits zero-count fields', () => {
    expect(engine.formatCounts(makeCounts({ passed: 3, warnings: 1, worstSeverity: 'warn' }))).toBe(
      '1 warning, 3 passed',
    );
  });

  it('reports zero counts as a statement rather than an empty segment', () => {
    expect(engine.formatCounts(makeCounts())).toBe('0 passed');
  });

  it('pluralizes the severity labels', () => {
    expect(engine.formatCounts(makeCounts({ errors: 2, warnings: 2, recommendations: 2 }))).toBe(
      '2 errors, 2 warnings, 2 recommendations',
    );
  });

  it('leaves the skip labels unchanged for any count', () => {
    expect(engine.formatCounts(makeCounts({ blocked: 3, optional: 4 }))).toBe('3 blocked, 4 skipped');
  });

  it('renders no per-field tokens', () => {
    const counts = makeCounts({ passed: 1, errors: 1, blocked: 1, optional: 1, worstSeverity: 'error' });

    for (const { text } of Object.values(richFormatter.tokens)) {
      expect(engine.formatCounts(counts)).not.toContain(text);
    }
  });
});

describe('formatCountLine', () => {
  it('labels the counts, so the line names itself as a tally', () => {
    const counts = makeCounts({ passed: 9, errors: 1, worstSeverity: 'error' });

    expect(engine.formatCountLine(counts, 1200)).toBe(`${FAILED_ERROR} Total: 1 error, 9 passed (1200ms)`);
  });

  it('leads with the passed token when nothing failed', () => {
    expect(engine.formatCountLine(makeCounts({ passed: 4 }), 300)).toBe(`${PASSED} Total: 4 passed (300ms)`);
  });

  it('shows a duration below the check-line floor', () => {
    expect(engine.formatCountLine(makeCounts({ passed: 1 }), 4)).toContain('(4ms)');
  });

  it('leads a blocked-only run with the passed token, since nothing failed', () => {
    expect(engine.formatCountLine(makeCounts({ blocked: 2 }), 100)).toBe(`${PASSED} Total: 2 blocked (100ms)`);
  });
});

describe('in colour', () => {
  const colorEngine = createLayoutEngine(richColorFormatter);

  it('paints each non-zero tally of a count line and leaves the label, separators, and duration unpainted', () => {
    const line = colorEngine.formatCountLine(makeCounts({ errors: 1, passed: 2, worstSeverity: 'error' }), 300);

    expect(line).toBe(
      `${FAILED_ERROR} Total: ${ESC}[1m${ESC}[31m1 error${ESC}[39m${ESC}[22m, ${ESC}[1m${ESC}[32m2 passed${ESC}[39m${ESC}[22m (300ms)`,
    );
  });

  it('leaves the statement of an empty count unpainted', () => {
    expect(colorEngine.formatCounts(makeCounts())).toBe('0 passed');
  });

  it('dims the rule of a section heading and leaves its name unpainted', () => {
    expect(colorEngine.formatHeading('Fixes', 'section')).toBe(
      `${ESC}[2m${BOX_LIGHT_HORIZONTAL}${BOX_LIGHT_HORIZONTAL}${ESC}[22m Fixes`,
    );
  });

  it('leaves a kit heading unpainted', () => {
    expect(colorEngine.formatHeading('deploy', 'kit')).toBe(engine.formatHeading('deploy', 'kit'));
  });

  it('renders the rich text once its escapes are stripped', () => {
    const counts = makeCounts({ warnings: 1, recommendations: 2, blocked: 1, optional: 3, worstSeverity: 'warn' });

    expect(stripEscapes(colorEngine.formatCountLine(counts, 120))).toBe(engine.formatCountLine(counts, 120));
  });
});

describe('verdict adjacency', () => {
  const counts = makeCounts({ passed: 2, errors: 1, worstSeverity: 'error' });
  const verdict = engine.token('failedError');

  it.each([
    ['count line', () => engine.formatCountLine(counts, 500)],
    [
      'table row',
      () =>
        engine.formatSummaryTable({
          rows: [makeRow({ name: 'infra', counts })],
          totals: counts,
          totalDurationMs: 500,
        })[2],
    ],
  ])('leaves no count against the verdict glyph on a %s', (_kind, render) => {
    expect((render() ?? '').slice(verdict.length)).not.toMatch(/^\d/u);
  });
});

describe(resolveWorstToken, () => {
  it.each([
    ['error', 'failedError'],
    ['warn', 'failedWarn'],
    ['recommend', 'failedRecommend'],
  ] as const)('maps %s to %s', (severity, expected) => {
    expect(resolveWorstToken(severity)).toBe(expected);
  });

  it('maps a run with no failures to the passed token', () => {
    expect(resolveWorstToken(null)).toBe('passed');
  });
});

describe('token and glyph', () => {
  it('pads a token to the gutter', () => {
    expect(engine.token('passed')).toBe(`${PASSED} `);
  });

  it('renders fix text behind the fix token', () => {
    expect(engine.formatFix('Run `rdy compile`.')).toBe(`${engine.token('fix')}Run \`rdy compile\`.`);
  });

  it('returns a glyph and one space for mid-line placement', () => {
    expect(engine.inlineGlyph('kit')).toBe(`${richFormatter.tokens.kit.text} `);
    expect(engine.inlineGlyph('skippedOptional')).toBe(`${SKIPPED} `);
  });

  it('returns an empty string for a token given no glyph by the formatter, so no orphan space is left behind', () => {
    const glyphless = createLayoutEngine({
      ...richFormatter,
      tokens: { ...richFormatter.tokens, kit: { text: '', width: 0 } },
    });

    expect(glyphless.inlineGlyph('kit')).toBe('');
  });

  it('indents by one gutter per level', () => {
    expect(engine.indent(0)).toBe('');
    expect(engine.indent(3)).toBe(' '.repeat(9));
  });
});

// region | Helpers
/** Returns a line's count of leading spaces, one per column. */
function measureIndent(line: string): number {
  return line.length - line.trimStart().length;
}

/**
 * Returns the display column at which a rendered line's name begins.
 *
 * Counts terminal cells, taking each glyph's width from the formatter, so a two-cell glyph counts twice.
 */
function measureNameColumn(line: string): number {
  const match = /^(?<indent> *)(?<glyph>\P{White_Space})(?<pad> +)/u.exec(line);
  const groups = match?.groups;
  if (groups === undefined) throw new Error(`Not a token-led line: ${JSON.stringify(line)}`);
  const { glyph, indent, pad } = groups;

  const token = Object.values(richFormatter.tokens).find((entry) => entry.text === glyph);
  if (token === undefined) throw new Error(`Unknown glyph: ${JSON.stringify(glyph)}`);

  return (indent?.length ?? 0) + token.width + (pad?.length ?? 0);
}
// endregion | Helpers
