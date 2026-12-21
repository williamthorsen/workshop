import path from 'node:path';

import type { RenderJob, WorkerRequest } from '../jobs/build-jobs.ts';
import type { ImageModel } from '../models/models.ts';
import type { RenderedEvent } from '../worker/parse-worker-event.ts';

/** One image of a run, with everything needed to reproduce it. */
export interface ImageRecord {
  /** The image's file name inside the run directory. */
  readonly file: string;
  readonly licence: { readonly name: string; readonly url: string };
  readonly mfluxVersion: string;
  /** The Hugging Face repository of the model that rendered the image. */
  readonly model: string;
  readonly negativePrompt: string | null;
  /** The full prompt: the style's template with the subject in place, or the literal prompt. */
  readonly prompt: string;
  readonly seed: number;
  readonly settings: {
    readonly guidance: number;
    /** Pixels; `null` in a dry run when the edit variant would derive it from the last reference. */
    readonly height: number | null;
    readonly references: readonly string[];
    /** Whether the edit variant derived the size from the last reference, as it does when the run states none. */
    readonly sizeFromReference: boolean;
    /** The denoising steps that mflux reported applying, or in a dry run the steps that the request names. */
    readonly steps: number;
    readonly variant: WorkerRequest['variant'];
    readonly width: number | null;
  };
  /** The style that the prompt comes from, or `null` for a literal prompt. */
  readonly style: string | null;
}

/** The record of one `generate` run, which `run.json` contains and `--json` prints. */
export interface RunRecord {
  /** When the run started, in ISO 8601. */
  readonly createdAt: string;
  /** Whether the record describes a run that `--dry-run` planned rather than rendered. */
  readonly dryRun: boolean;
  /** The job that failed, or `null` when none did. */
  readonly failure: { readonly message: string; readonly seed: number; readonly style: string | null } | null;
  /** The images that the run rendered, or in a dry run would render, in job order. */
  readonly images: readonly ImageRecord[];
  /** The image-tools release that ran, which a spec names to reproduce the run. */
  readonly imageToolsVersion: string;
  /** The `--model` id. */
  readonly modelId: string;
  readonly runDir: string;
  /** The absolute path of the spec that the run read, or `null` when it did not read one. */
  readonly spec: string | null;
  /** The subject placed into each style, or `null` for a literal prompt. */
  readonly subject: string | null;
}

/** What a run produced, from which `buildRunRecord` states its record. */
export interface RunOutcome {
  /** The job that failed and why. */
  readonly failure: { readonly index: number; readonly message: string } | undefined;
  /** The mflux release that the worker reported, or the pinned one for a dry run. */
  readonly mfluxVersion: string;
  /** The worker's events for the jobs that it rendered; `undefined` for a dry run. */
  readonly rendered: readonly RenderedEvent[] | undefined;
}

/** Builds the record of a run of `request` with `model`, started at `createdAt`, from what the run produced. */
export function buildRunRecord(input: {
  createdAt: Date;
  imageToolsVersion: string;
  model: ImageModel;
  outcome: RunOutcome;
  request: WorkerRequest;
  runDir: string;
  spec: string | null;
  subject: string | null;
}): RunRecord {
  const { createdAt, imageToolsVersion, model, outcome, request, runDir, spec, subject } = input;
  const failedJob = outcome.failure === undefined ? undefined : request.jobs[outcome.failure.index];
  const images =
    outcome.rendered === undefined
      ? request.jobs.map((job) => recordImage(job, undefined, model, outcome.mfluxVersion, request))
      : outcome.rendered.flatMap((event) => {
          const job = request.jobs[event.index];
          return job === undefined ? [] : [recordImage(job, event, model, outcome.mfluxVersion, request)];
        });
  return {
    createdAt: createdAt.toISOString(),
    dryRun: outcome.rendered === undefined,
    failure:
      outcome.failure === undefined || failedJob === undefined
        ? null
        : { message: outcome.failure.message, seed: failedJob.seed, style: failedJob.style },
    images,
    imageToolsVersion,
    modelId: model.id,
    runDir,
    spec,
    subject,
  };
}

// region | Helpers

/** States one image from its job and, unless the run is dry, the worker's report of what it rendered. */
function recordImage(
  job: RenderJob,
  event: RenderedEvent | undefined,
  model: ImageModel,
  mfluxVersion: string,
  request: WorkerRequest,
): ImageRecord {
  return {
    file: path.basename(job.output),
    licence: model.licence,
    mfluxVersion,
    model: model.modelName,
    negativePrompt: job.negativePrompt,
    prompt: job.prompt,
    seed: job.seed,
    settings: {
      guidance: request.guidance,
      height: event?.height ?? job.height,
      references: request.references,
      sizeFromReference: job.width === null,
      steps: event?.steps ?? request.steps,
      variant: request.variant,
      width: event?.width ?? job.width,
    },
    style: job.style,
  };
}

// endregion | Helpers
