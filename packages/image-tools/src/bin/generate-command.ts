import { mkdirSync, rmdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { serializeReadout } from '@williamthorsen/readout';
import { CliError, type Command, createCli, UsageError, type Writer } from '@williamthorsen/toolbelt.cli/candidate';

import { ALL_STYLES, type Style } from '../catalogue/read-catalogue.ts';
import { buildJobs, LITERAL_PROMPT_LABEL, type WorkerRequest } from '../jobs/build-jobs.ts';
import { parseSeed, parseSize } from '../jobs/parse-flag-values.ts';
import { DEFAULT_MODEL_ID, type ImageModel, MODEL_IDS, MODELS } from '../models/models.ts';
import { CACHE_SUBDIR, resolveDefaultOutputDir } from '../output/resolve-default-output-dir.ts';
import { buildRunRecord, type RunRecord } from '../record/build-run-record.ts';
import { MFLUX_VERSION } from '../worker/run-worker.ts';
import { type GenerateInvocation, resolveGenerateOptions } from './resolve-generate-options.ts';
import type { RunEffects } from './run.ts';

/** The exit code of a run that could not find `uv`, the external command that runs the worker. */
export const EXIT_MISSING_COMMAND = 127;

/** The name of the record that each run writes beside its images. */
export const RECORD_FILE = 'run.json';

const { defineCommand } = createCli<RunEffects>();

/** Defines the `generate` command, whose help lists `styles`, the catalogue's style names. */
export function defineGenerateCommand(styles: readonly Style[]): Command<RunEffects> {
  return defineCommand({
    summary: 'Render a subject in one or more named styles',
    description: `Fill each style's prompt with the subject and render every style and seed with one model, loaded once. Write each image to <output-dir>/<timestamp>/<style>-<seed>.png, and run.json beside them, which states per image the model, its licence, the mflux version, the full prompt, the seed, and the settings. Reference images route the run to the model's edit variant. --spec reads the subject or a literal prompt, the styles, the model, the size, the seeds, the references, and the output directory from a YAML file, and a flag given with it overrides the file's value. Rendering requires Apple Silicon and uv, which runs mflux ${MFLUX_VERSION}; the first run of a model downloads its weights from Hugging Face.`,
    operands: [
      {
        name: 'subject',
        description: 'What to render, such as "a lighthouse in a storm"; required unless --spec gives it',
        optional: true,
      },
    ],
    flags: {
      dryRun: {
        type: 'boolean',
        short: 'n',
        description: 'Print the images and prompts that the run would render, and render nothing',
      },
      json: { type: 'boolean', description: 'Print the run record as JSON on stdout' },
      model: {
        type: 'string',
        short: 'm',
        description: `The model to render with: ${new Intl.ListFormat('en', { type: 'disjunction' }).format(MODEL_IDS)}. Default: ${DEFAULT_MODEL_ID}`,
        valueHint: 'id',
        choices: MODEL_IDS,
      },
      outputDir: {
        type: 'path',
        short: 'o',
        description: `The directory in which each run creates its own. Default: $XDG_CACHE_HOME/${CACHE_SUBDIR}/<project>, or ~/.cache/${CACHE_SUBDIR}/<project>, where <project> is the repository's name, or the working directory's outside one`,
        valueHint: 'dir',
      },
      reference: {
        type: 'path',
        short: 'r',
        multiple: true,
        description: 'A reference image to edit from; requires a model with an edit variant',
        valueHint: 'image',
      },
      seed: {
        type: 'string',
        multiple: true,
        description: 'A seed to render each style with. Default: one random seed',
        valueHint: 'n',
        parse: parseSeed,
      },
      size: {
        type: 'string',
        description: 'The image size, in multiples of 32. Default: 1024x1024, or from the last reference',
        valueHint: 'WIDTHxHEIGHT',
        parse: parseSize,
      },
      spec: {
        type: 'path',
        description: 'A YAML render spec to read the run from; relative paths in it resolve against its directory',
        valueHint: 'file',
      },
      style: {
        type: 'string',
        short: 's',
        multiple: true,
        description: `A style to render, or ${ALL_STYLES} for every style. Required`,
        valueHint: 'name',
      },
    },
    epilog: `Models:\n${formatModelList(MODELS)}\n\nStyles:\n${formatStyleList(styles)}`,
    examples: [
      {
        description: 'Render a subject in two styles',
        command: '{invocation} "a lighthouse in a storm" --style oil --style engraving',
      },
      {
        description: 'Render every style with two seeds',
        command: '{invocation} "a fox in the snow" --style all --seed 1 --seed 2',
      },
      {
        description: 'Restyle an existing picture',
        command: '{invocation} "the same scene" --style watercolor --reference ./scene.png',
      },
      {
        description: 'Render a spec file with another seed',
        command: '{invocation} --spec ./lighthouse.render.yaml --seed 7',
      },
    ],
    run: ({ context, flags, operands, stderr, stdout }) =>
      runGenerate(
        context,
        styles,
        {
          isDryRun: flags.dryRun,
          isJson: flags.json,
          modelId: flags.model,
          outputDir: flags.outputDir,
          references: flags.reference,
          seeds: flags.seed,
          size: flags.size,
          spec: flags.spec,
          styleNames: flags.style,
          subject: operands.subject,
        },
        { stderr, stdout },
      ),
  });
}

// region | Helpers

/** Creates the run directory under `parent`, suffixing `-2`, `-3`, and so on when the name is taken. */
function createRunDir(parent: string, name: string): string {
  mkdirSync(parent, { recursive: true });
  for (let attempt = 1; ; attempt++) {
    const candidate = path.join(parent, attempt === 1 ? name : `${name}-${attempt}`);
    try {
      mkdirSync(candidate);
      return candidate;
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
    }
  }
}

/** Renders the dry run's plan for a person: each image with its prompts, then the run that it describes. */
function formatDryRun(record: RunRecord, request: WorkerRequest): string {
  const { guidance, steps } = request;
  const images = record.images.map((image) => {
    const negative = image.negativePrompt === null ? '' : `\n  negative prompt: ${image.negativePrompt}`;
    return `${image.style ?? LITERAL_PROMPT_LABEL}, seed ${image.seed} -> ${image.file}\n  prompt: ${image.prompt}${negative}\n`;
  });
  return `${images.join('')}thor-image generate: dry run; would render ${formatImageCount(record.images.length)} with ${record.modelId} at ${steps} steps, guidance ${guidance} into ${record.runDir}\n`;
}

/** Counts images in words: `1 image`, `2 images`. */
function formatImageCount(count: number): string {
  return `${count} ${count === 1 ? 'image' : 'images'}`;
}

/** Lists each model for help with its licence and whether a style's negative prompt reaches it. */
function formatModelList(models: readonly ImageModel[]): string {
  const width = Math.max(...models.map(({ id }) => id.length));
  return models
    .map((model) => {
      const negative = model.appliesNegativePrompt ? 'applies negative_prompt' : 'ignores negative_prompt';
      const isDefault = model.id === DEFAULT_MODEL_ID ? ' (default)' : '';
      return `  ${model.id.padEnd(width)}  ${model.licence.name}; ${negative}${isDefault}`;
    })
    .join('\n');
}

/** Formats a date as `YYYYMMDD-HHMMSSZ` in UTC. */
function formatRunName(date: Date): string {
  return date
    .toISOString()
    .replaceAll(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z')
    .replace('T', '-');
}

/** Lists the style names for help, wrapped to the width of a help page. */
function formatStyleList(styles: readonly Style[]): string {
  const lines: string[] = [];
  let line = ' ';
  for (const { name } of styles) {
    if (line.length + name.length + 1 > 78) {
      lines.push(line);
      line = ' ';
    }
    line += ` ${name}`;
  }
  lines.push(line);
  return lines.join('\n');
}

/** Reports whether `filePath` names a regular file. */
function isFile(filePath: string): boolean {
  try {
    return statSync(filePath).isFile();
  } catch {
    return false;
  }
}

/** Moves each job's output from the planned run directory to the one that was created. */
function relocateJobs(request: WorkerRequest, planned: string, actual: string): WorkerRequest {
  if (planned === actual) return request;
  return {
    ...request,
    jobs: request.jobs.map((job) => ({ ...job, output: path.join(actual, path.basename(job.output)) })),
  };
}

/** Returns the model with the `--model` id, which the flag's choices restrict to a known one. */
function requireModel(modelId: string): ImageModel {
  const model = MODELS.find(({ id }) => id === modelId);
  if (model === undefined) throw new Error(`The model registry lacks ${modelId}, which --model accepted.`);
  return model;
}

/** Runs `generate`: builds the jobs, renders them through the worker unless dry, and writes the record. */
async function runGenerate(
  effects: RunEffects,
  styles: readonly Style[],
  invocation: GenerateInvocation,
  streams: { stderr: Writer; stdout: Writer },
): Promise<number> {
  const { stderr, stdout } = streams;
  const createdAt = effects.now();
  const imageToolsVersion = effects.resolveVersion();
  const options = resolveGenerateOptions(invocation, imageToolsVersion);
  const model = requireModel(options.modelId);
  const parent =
    options.outputDir ??
    resolveDefaultOutputDir({ env: effects.env, homeDir: effects.homeDir, projectName: effects.readProjectName() });
  const runName = formatRunName(createdAt);
  const seeds = options.seeds.length > 0 ? options.seeds : [effects.drawSeed()];

  const built = buildJobs({ ...options, model, runDir: path.join(parent, runName), seeds }, styles, isFile);
  if (!built.ok) throw new UsageError(built.problem, { suggestion: built.suggestion });

  if (options.isDryRun) {
    const record = buildRunRecord({
      createdAt,
      imageToolsVersion,
      model,
      outcome: { failure: undefined, mfluxVersion: MFLUX_VERSION, rendered: undefined },
      request: built.request,
      runDir: path.join(parent, runName),
      spec: options.spec,
      subject: options.source.kind === 'subject' ? options.source.subject : null,
    });
    stdout.write(options.isJson ? serializeRecord(record) : formatDryRun(record, built.request));
    return 0;
  }

  if (effects.platform !== 'darwin' || effects.arch !== 'arm64') {
    throw new CliError(
      `mflux renders on Apple Silicon (darwin on arm64) only, not ${effects.platform} on ${effects.arch}`,
    );
  }

  const runDir = createRunDir(parent, runName);
  const request = relocateJobs(built.request, path.join(parent, runName), runDir);
  const total = request.jobs.length;
  const outcome = await effects.runWorker(request, {
    env: effects.env,
    onEvent: (event) => {
      if (event.event === 'started') {
        stderr.write(
          `thor-image generate: rendering ${formatImageCount(total)} with ${model.id} (mflux ${event.mfluxVersion})\n`,
        );
      } else if (event.event === 'rendered') {
        const job = request.jobs[event.index];
        if (job !== undefined)
          stderr.write(
            `rendered ${job.style ?? LITERAL_PROMPT_LABEL}, seed ${job.seed} (${event.index + 1}/${total})\n`,
          );
      }
    },
  });

  if (!outcome.ok && outcome.kind === 'missing-uv') {
    rmdirSync(runDir);
    throw new CliError('uv is not on PATH; install it with brew install uv, then run thor-image generate again', {
      exitCode: EXIT_MISSING_COMMAND,
    });
  }

  // The worker renders in job order, so the job after the last one rendered is the one that failed.
  const failure = outcome.ok ? undefined : { index: outcome.rendered.length, message: outcome.problem };
  const record = buildRunRecord({
    createdAt,
    imageToolsVersion,
    model,
    outcome: {
      failure,
      mfluxVersion: outcome.mfluxVersion ?? MFLUX_VERSION,
      rendered: outcome.rendered,
    },
    request,
    runDir,
    spec: options.spec,
    subject: options.source.kind === 'subject' ? options.source.subject : null,
  });
  writeFileSync(path.join(runDir, RECORD_FILE), serializeRecord(record));
  if (options.isJson) stdout.write(serializeRecord(record));

  if (!outcome.ok) {
    throw new CliError(
      `${outcome.problem}; wrote ${record.images.length} of ${formatImageCount(total)} and ${RECORD_FILE} to ${runDir}`,
    );
  }
  if (!options.isJson)
    stdout.write(`thor-image generate: wrote ${formatImageCount(total)} and ${RECORD_FILE} to ${runDir}\n`);
  return 0;
}

/** Serializes the record as one JSON document ending in a newline. */
function serializeRecord(record: RunRecord): string {
  return `${serializeReadout({ data: record, sensitive: [] })}\n`;
}

// endregion | Helpers
