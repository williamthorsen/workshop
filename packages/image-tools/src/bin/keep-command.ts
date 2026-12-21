import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { serializeReadout } from '@williamthorsen/readout';
import { CliError, type Command, createCli, UsageError, type Writer } from '@williamthorsen/toolbelt.cli/candidate';

import { buildSpec } from '../keep/build-spec.ts';
import { updateKeptRecord } from '../keep/update-kept-record.ts';
import { parseRunRecord } from '../record/parse-run-record.ts';
import { describeFileError } from './describe-file-error.ts';
import { RECORD_FILE } from './generate-command.ts';
import { isFile } from './is-file.ts';
import type { RunEffects } from './run.ts';

/** The name of the list of kept images that `keep` writes into a run directory. */
export const KEPT_FILE = 'kept.json';

/** The suffix of the spec file that `keep` writes beside the copied image. */
export const SPEC_SUFFIX = '.render.yaml';

const { defineCommand } = createCli<RunEffects>();

/** Defines the `keep` command. */
export function defineKeepCommand(): Command<RunEffects> {
  return defineCommand({
    summary: 'Copy a chosen image out of a run with the spec that reproduces it',
    description: `Copy an image of a run to <dir>/<name>.png and write <dir>/<name>${SPEC_SUFFIX} beside it, the spec from which generate --spec renders the same image: the image-tools version, the model, the subject and style or the literal prompt, the seed, the size unless the edit variant derived it from a reference, and the references relative to the spec. Record the adoption in the run directory's ${KEPT_FILE}, which lists each kept image with its destination. Print the paths of the copy and the spec. An existing copy or spec is replaced only with --force. Keep needs neither Apple Silicon nor uv.`,
    operands: [{ name: 'image', description: 'An image in a run directory that generate wrote' }],
    flags: {
      force: { type: 'boolean', description: 'Replace an existing copy and spec' },
      json: { type: 'boolean', description: 'Print the paths of the copy and the spec as JSON on stdout' },
      name: {
        type: 'string',
        description: "The name of the copy and the spec, without an extension. Default: the image's own name",
        valueHint: 'name',
      },
      to: {
        type: 'path',
        description: 'The directory to copy the image into, which keep creates when it is absent. Required',
        valueHint: 'dir',
      },
    },
    examples: [
      {
        description: 'Keep an image as assets/hero.png with assets/hero.render.yaml',
        command: '{invocation} ./runs/20261124-123456/oil-1042.png --to ./assets --name hero',
      },
    ],
    run: ({ context, flags, operands, stderr, stdout }) =>
      runKeep(
        context,
        { image: operands.image, isForced: flags.force, isJson: flags.json, name: flags.name, to: flags.to },
        { stderr, stdout },
      ),
  });
}

// region | Helpers

/** Reads a file that may not exist yet, returning `undefined` for an absent one. */
function readOptionalFile(filePath: string): string | undefined {
  try {
    return readFileSync(filePath, 'utf8');
  } catch (error) {
    if (describeFileError(error) === 'ENOENT') return undefined;
    throw new CliError(`cannot read ${filePath}: ${describeFileError(error)}`);
  }
}

/** Runs `keep`: validates the image against its run's record, copies it, writes its spec, and records the adoption. */
function runKeep(
  effects: RunEffects,
  options: { image: string; isForced: boolean; isJson: boolean; name: string | undefined; to: string | undefined },
  streams: { stderr: Writer; stdout: Writer },
): number {
  if (options.to === undefined) throw new UsageError('--to is required; name the directory to copy the image into');
  const file = path.basename(options.image);
  const base = options.name ?? path.basename(file, path.extname(file));
  validateName(base);

  const imagePath = path.resolve(effects.cwd, options.image);
  const runDir = path.dirname(imagePath);
  const shownRunDir = path.dirname(options.image);
  const shownRecordPath = path.join(shownRunDir, RECORD_FILE);

  let text: string;
  try {
    text = readFileSync(path.join(runDir, RECORD_FILE), 'utf8');
  } catch (error) {
    throw new CliError(
      `cannot read ${shownRecordPath}: ${describeFileError(error)}; give an image in a directory that generate wrote`,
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
      `${shownRunDir} is the record of a dry run, which rendered no images; run generate without --dry-run first`,
    );
  }
  const image = record.images.find((candidate) => candidate.file === file);
  if (image === undefined) throw new CliError(`${shownRecordPath} does not list ${file}; give an image of the run`);
  if (!isFile(imagePath)) throw new CliError(`${options.image} is missing; it may have been deleted`);

  const specDir = options.to;
  const spec = buildSpec({ image, run: record, runDir, specDir });
  if (!spec.ok) throw new CliError(`the run record ${shownRecordPath} is invalid: ${spec.problem}`);

  const copyPath = path.join(specDir, `${base}.png`);
  const specPath = path.join(specDir, `${base}${SPEC_SUFFIX}`);
  if (!options.isForced) {
    const existing = [copyPath, specPath].filter((target) => existsSync(target));
    if (existing.length > 0) {
      throw new CliError(
        `${new Intl.ListFormat('en').format(existing)} already ${existing.length === 1 ? 'exists' : 'exist'}; give --force to replace, or --name to keep the image under another name`,
      );
    }
  }

  const keptPath = path.join(runDir, KEPT_FILE);
  const kept = updateKeptRecord(readOptionalFile(keptPath), {
    file,
    keptAt: effects.now().toISOString(),
    spec: specPath,
    to: copyPath,
  });
  if (!kept.ok) {
    throw new CliError(
      `the list of kept images ${path.join(shownRunDir, KEPT_FILE)} is invalid:\n${kept.problems.map((problem) => `  ${problem}`).join('\n')}`,
    );
  }

  try {
    mkdirSync(specDir, { recursive: true });
    copyFileSync(imagePath, copyPath);
    writeFileSync(specPath, spec.text);
  } catch (error) {
    throw new CliError(`cannot write to ${specDir}: ${describeFileError(error)}`);
  }
  try {
    writeFileSync(keptPath, kept.text);
  } catch (error) {
    throw new CliError(`cannot write ${keptPath}: ${describeFileError(error)}`);
  }

  for (const reference of image.settings.references) {
    const absolute = path.resolve(runDir, reference);
    if (!isFile(absolute)) {
      streams.stderr.write(`thor-image keep: the reference ${absolute} is missing; generate --spec needs it\n`);
    }
  }
  streams.stdout.write(
    options.isJson
      ? `${serializeReadout({ data: { image: copyPath, spec: specPath }, sensitive: [] })}\n`
      : `${copyPath}\n${specPath}\n`,
  );
  return 0;
}

/** Refuses a name that is empty, contains a path separator, or already ends in the copy's extension. */
function validateName(name: string): void {
  if (name === '' || name.includes('/') || name.includes('\\')) {
    throw new UsageError(`--name takes a file name without a directory, not ${JSON.stringify(name)}`);
  }
  if (name.toLowerCase().endsWith('.png')) {
    throw new UsageError(`--name takes the name without its extension; give ${name.slice(0, -'.png'.length)}`);
  }
}

// endregion | Helpers
