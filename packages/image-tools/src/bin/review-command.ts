import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { serializeReadout } from '@williamthorsen/readout';
import { CliError, type Command, createCli, type Writer } from '@williamthorsen/toolbelt.cli/candidate';

import { parseRunRecord } from '../record/parse-run-record.ts';
import { buildContactSheet } from '../review/build-contact-sheet.ts';
import { describeFileError } from './describe-file-error.ts';
import { RECORD_FILE } from './generate-command.ts';
import { isFile } from './is-file.ts';
import type { RunEffects } from './run.ts';

/** The name of the contact sheet that `review` writes into a run directory. */
export const REVIEW_FILE = 'review.html';

const { defineCommand } = createCli<RunEffects>();

/** Defines the `review` command. */
export function defineReviewCommand(): Command<RunEffects> {
  return defineCommand({
    summary: "Write a contact sheet of a run's images",
    description: `Read the run directory's ${RECORD_FILE} and write ${REVIEW_FILE} beside it: a page that shows the run's images side by side, one section per style with its prompt, each image labelled with its style and seed. Print the page's path. An image whose file is gone is shown as missing and reported on stderr. Running review again replaces the page. Review needs neither Apple Silicon nor uv.`,
    operands: [{ name: 'run-dir', description: 'A run directory that generate wrote' }],
    flags: {
      json: { type: 'boolean', description: "Print the page's path and the missing files as JSON on stdout" },
    },
    examples: [
      { description: 'Write the contact sheet and open it', command: 'open "$({invocation} ./runs/20261124-123456)"' },
    ],
    run: ({ context, flags, operands, stderr, stdout }) =>
      runReview(context, { isJson: flags.json, runDir: operands['run-dir'] }, { stderr, stdout }),
  });
}

// region | Helpers

/** Runs `review`: reads and validates the record, writes the contact sheet, and reports its path. */
function runReview(
  effects: RunEffects,
  options: { isJson: boolean; runDir: string },
  streams: { stderr: Writer; stdout: Writer },
): number {
  const runDir = path.resolve(effects.cwd, options.runDir);
  const recordPath = path.join(runDir, RECORD_FILE);
  const shownRecordPath = path.join(options.runDir, RECORD_FILE);

  let text: string;
  try {
    text = readFileSync(recordPath, 'utf8');
  } catch (error) {
    throw new CliError(
      `cannot read ${shownRecordPath}: ${describeFileError(error)}; give a directory that generate wrote`,
    );
  }

  const parsed = parseRunRecord(text);
  if (!parsed.ok) {
    throw new CliError(
      `the run record ${shownRecordPath} is invalid:\n${parsed.problems.map((problem) => `  ${problem}`).join('\n')}`,
    );
  }
  const { record } = parsed;
  if (record.dryRun) {
    throw new CliError(
      `${options.runDir} is the record of a dry run, which rendered no images; run generate without --dry-run first`,
    );
  }

  const missing = record.images.map((image) => image.file).filter((file) => !isFile(path.join(runDir, file)));
  const missingSet = new Set(missing);
  const sheetPath = path.join(runDir, REVIEW_FILE);
  try {
    writeFileSync(
      sheetPath,
      buildContactSheet(record, (file) => !missingSet.has(file)),
    );
  } catch (error) {
    throw new CliError(`cannot write ${sheetPath}: ${describeFileError(error)}`);
  }

  for (const file of missing) streams.stderr.write(`thor-image review: ${file} is missing from ${options.runDir}\n`);
  streams.stdout.write(
    options.isJson ? `${serializeReadout({ data: { missing, path: sheetPath }, sensitive: [] })}\n` : `${sheetPath}\n`,
  );
  return 0;
}

// endregion | Helpers
