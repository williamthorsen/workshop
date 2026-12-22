import { defineGlyphSet, type Glyph } from '@williamthorsen/toolbelt.terminal/candidate';
import ansiStyles, { type CSPair } from 'ansi-styles';

import type { CountKey } from '../kits/types.ts';

const BACKHAND_INDEX_POINTING_RIGHT = '\u{1F449}';
const BOX_HEAVY_HORIZONTAL = '\u{2501}';
const BOX_LIGHT_HORIZONTAL = '\u{2500}';
const CHECK_MARK_BUTTON = '\u{2705}';
const CLIPBOARD = '\u{1F4CB}';
const CROSS_MARK = '\u{274C}';
const FILE_FOLDER = '\u{1F4C1}';
const FLOPPY_DISK = '\u{1F4BE}';
const GLOBE_WITH_MERIDIANS = '\u{1F310}';
const LARGE_ORANGE_DIAMOND = '\u{1F536}';
const LIGHT_BULB = '\u{1F4A1}';
const MEDIUM_WHITE_CIRCLE = '\u{26AA}';
const MIDDLE_DOT = '\u{00B7}';
const NOTEBOOK = '\u{1F4D3}';
const NO_ENTRY = '\u{1F6AB}';
const PACKAGE = '\u{1F4E6}';
const PAGE_FACING_UP = '\u{1F4C4}';
const TEST_TUBE = '\u{1F9EA}';
const WRENCH = '\u{1F527}';

/**
 * Every token given a glyph by a formatter.
 *
 * Two kinds share the list: A status token reports what became of a check, and a role token names what a
 * thing is -- a kit, a checklist, the source from which one came. Both resolve through the same vocabulary,
 * so a style declares its glyphs in one place.
 */
export const TOKEN_NAMES = [
  'blockedPrecondition',
  'check',
  'checklist',
  'failedError',
  'failedRecommend',
  'failedWarn',
  'fix',
  'kit',
  'kitSource',
  'passed',
  'skippedOptional',
  'sourceDirectory',
  'sourcePackage',
  'sourceRemote',
  'written',
] as const;

export type TokenName = (typeof TOKEN_NAMES)[number];

export type HeadingLevel = 'kit' | 'section';

/** A vocabulary of status tokens and heading rule characters, from which the layout engine derives geometry. */
export interface Formatter {
  /** Character separating a check's name from its inline detail. The engine supplies the spaces around it. */
  detailSeparator: string;

  /** Label leading a remediation hint. The engine supplies the space after it. */
  hintPrefix: string;

  paint: Paint;

  rules: Record<HeadingLevel, string>;

  tokens: Readonly<Record<TokenName, Glyph>>;
}

/** Styling that a formatter applies to text whose geometry the engine has already decided. */
export interface Paint {
  rule(text: string): string;
  tally(key: CountKey, text: string): string;
}

/**
 * Each token's emoji and the ASCII word that stands for it in plain output.
 *
 * Each plain status is a word rather than a symbol, so `grep FAIL` finds a failure. The role tokens have no
 * plain glyph: They name what a thing is rather than reporting an outcome, and an uppercase word in the
 * status column would read as a status. Position already says which role a name plays, whether it is a
 * heading's segment or a listed row, and the engine still reserves the column for a glyph of zero width.
 */
const GLYPHS = defineGlyphSet<TokenName>({
  blockedPrecondition: { plain: 'BLOCK', rich: NO_ENTRY },
  check: { plain: '', rich: TEST_TUBE },
  checklist: { plain: '', rich: CLIPBOARD },
  failedError: { plain: 'FAIL', rich: CROSS_MARK },
  failedRecommend: { plain: 'RECO', rich: LIGHT_BULB },
  failedWarn: { plain: 'WARN', rich: LARGE_ORANGE_DIAMOND },
  fix: { plain: 'FIX', rich: WRENCH },
  kit: { plain: '', rich: NOTEBOOK },
  kitSource: { plain: '', rich: PAGE_FACING_UP },
  passed: { plain: 'PASS', rich: CHECK_MARK_BUTTON },
  skippedOptional: { plain: 'SKIP', rich: MEDIUM_WHITE_CIRCLE },
  sourceDirectory: { plain: '', rich: FILE_FOLDER },
  sourcePackage: { plain: '', rich: PACKAGE },
  sourceRemote: { plain: '', rich: GLOBE_WITH_MERIDIANS },
  written: { plain: 'WRITE', rich: FLOPPY_DISK },
});

/** Paint that leaves text as it is. */
const UNPAINTED: Paint = {
  rule: (text) => text,
  tally: (_key, text) => text,
};

/**
 * A formatter whose output is printable ASCII throughout, which keeps it readable in a CI log, by `grep`
 * and a screen reader, and in a terminal with no emoji font.
 */
export const plainFormatter: Formatter = {
  detailSeparator: '-',
  hintPrefix: 'Hint:',
  paint: UNPAINTED,
  rules: {
    kit: '=',
    section: '-',
  },
  tokens: GLYPHS.plain,
};

/** A formatter whose tokens are emoji. */
export const richFormatter: Formatter = {
  detailSeparator: MIDDLE_DOT,
  hintPrefix: `${BACKHAND_INDEX_POINTING_RIGHT} Hint:`,
  paint: UNPAINTED,
  rules: {
    kit: BOX_HEAVY_HORIZONTAL,
    section: BOX_LIGHT_HORIZONTAL,
  },
  tokens: GLYPHS.rich,
};

/**
 * Each tally's colour, from the terminal's 16-colour palette so that it follows the reader's theme.
 *
 * Blocked shares the error colour: A failed precondition stopped checks that were meant to run.
 */
const TALLY_COLORS: Readonly<Record<CountKey, CSPair>> = {
  blocked: ansiStyles.red,
  errors: ansiStyles.red,
  optional: ansiStyles.blackBright,
  passed: ansiStyles.green,
  recommendations: ansiStyles.blackBright,
  warnings: ansiStyles.yellow,
};

/** A rich formatter whose tallies are bold and coloured by outcome and whose rules are dimmed. */
export const richColorFormatter: Formatter = {
  ...richFormatter,
  paint: {
    rule: (text) => wrap(ansiStyles.dim, text),
    tally: (key, text) => wrap(ansiStyles.bold, wrap(TALLY_COLORS[key], text)),
  },
};

/**
 * Each token glyph that rich output prints, mapped to what plain output prints in its place.
 *
 * Text that quotes rich output, such as a doc's sample, reads as plain output once each key is replaced by its value.
 * An empty value marks a glyph that plain output omits.
 */
export const PLAIN_BY_RICH_GLYPH: ReadonlyMap<string, string> = new Map(
  TOKEN_NAMES.map((name): [string, string] => [GLYPHS.rich[name].text, GLYPHS.plain[name].text]),
);

// region | Helpers

/** Returns `text` between the opening and closing codes of `style`. */
function wrap(style: CSPair, text: string): string {
  return `${style.open}${text}${style.close}`;
}

// endregion | Helpers
