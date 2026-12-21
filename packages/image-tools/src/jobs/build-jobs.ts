import path from 'node:path';

import { fillTemplate } from '../catalogue/fill-template.ts';
import { ALL_STYLES, type Style } from '../catalogue/read-catalogue.ts';
import { type ImageModel, MODELS } from '../models/models.ts';
import { findNearestName } from '../portable/find-nearest-name.ts';
import type { Size } from './parse-flag-values.ts';

/** What `generate` was asked to render, with paths already absolute. */
export interface GenerateRequest {
  readonly model: ImageModel;
  /** Absolute paths of the reference images, which route every job to the model's edit variant. */
  readonly references: readonly string[];
  /** The directory into which the run writes its images. */
  readonly runDir: string;
  readonly seeds: readonly number[];
  /** The requested size, or `undefined` for the default. */
  readonly size: Size | undefined;
  /** The text from which each prompt comes: a subject placed into styles, or a literal prompt. */
  readonly source: PromptSource;
}

/**
 * The text from which a run's prompts come: a subject that fills each named style (style names as given, or `all`),
 * or one literal prompt with an optional negative prompt, rendered without a style.
 */
export type PromptSource =
  | { readonly kind: 'prompt'; readonly negativePrompt: string | undefined; readonly prompt: string }
  | { readonly kind: 'subject'; readonly styleNames: readonly string[]; readonly subject: string };

/** One image for the worker to render. */
export interface RenderJob {
  readonly height: number | null;
  readonly negativePrompt: string | null;
  /** The absolute path of the PNG to write. */
  readonly output: string;
  readonly prompt: string;
  readonly seed: number;
  /** The style that the prompt comes from, or `null` for a literal prompt. */
  readonly style: string | null;
  /** `null`, with `height`, when the edit variant derives the size from the last reference. */
  readonly width: number | null;
}

/** The document that the worker reads on stdin: one model variant, its settings, and the jobs that it renders. */
export interface WorkerRequest {
  readonly guidance: number;
  readonly jobs: readonly RenderJob[];
  /** The `--model` id of the model to load. */
  readonly model: string;
  /** The Hugging Face repository from which mflux resolves the model's config. */
  readonly modelName: string;
  /** The mflux pipeline class of the variant, as `module:Class`. */
  readonly pipeline: string;
  readonly references: readonly string[];
  readonly steps: number;
  readonly variant: 'edit' | 'txt2img';
}

/** The outcome of building jobs: the worker's request, or a usage problem with the nearest valid name. */
export type BuildJobsResult =
  { ok: true; request: WorkerRequest } | { ok: false; problem: string; suggestion?: string | undefined };

/** The name that stands for the style of an image rendered from a literal prompt, in its file name and in reports. */
export const LITERAL_PROMPT_LABEL = 'prompt';

/** The size of an image rendered from text alone when `--size` is absent. */
export const DEFAULT_SIZE: Size = { height: 1024, width: 1024 };

/**
 * Validates `request` against the catalogue's `styles` and the model, and returns one job per distinct style and
 * seed, style-major in the order given (catalogue order for `all`). `isFile` reports whether a reference exists.
 */
export function buildJobs(
  request: GenerateRequest,
  styles: readonly Style[],
  isFile: (filePath: string) => boolean,
): BuildJobsResult {
  const { model, references, runDir, size, source } = request;
  const prompts = resolvePrompts(source, styles, model);
  if (!prompts.ok) return prompts;

  if (references.length > 0 && model.maxReferences === 0) {
    const editors = MODELS.filter(({ maxReferences }) => maxReferences > 0).map(({ id }) => id);
    return {
      ok: false,
      problem: `${model.id} has no edit variant, so it takes no --reference; use --model ${new Intl.ListFormat('en', { type: 'disjunction' }).format(editors)}`,
    };
  }
  if (references.length > model.maxReferences) {
    return {
      ok: false,
      problem: `${model.id} takes at most ${model.maxReferences} references, not ${references.length}`,
    };
  }
  const missing = references.find((reference) => !isFile(reference));
  if (missing !== undefined) return { ok: false, problem: `--reference ${missing}: file not found` };

  const { height, width } = size ?? (references.length > 0 ? { height: null, width: null } : DEFAULT_SIZE);
  const seeds = [...new Set(request.seeds)];
  const variant = references.length > 0 ? 'edit' : 'txt2img';
  const pipeline = model.pipelines[variant];
  if (pipeline === undefined) throw new Error(`The model registry lacks the ${variant} pipeline of ${model.id}.`);
  const jobs = prompts.prompts.flatMap(({ negativePrompt, prompt, style }) =>
    seeds.map((seed) => ({
      height,
      negativePrompt: model.appliesNegativePrompt ? (negativePrompt ?? null) : null,
      output: path.join(runDir, `${style ?? LITERAL_PROMPT_LABEL}-${seed}.png`),
      prompt,
      seed,
      style,
      width,
    })),
  );
  return {
    ok: true,
    request: {
      guidance: model.guidance,
      jobs,
      model: model.id,
      modelName: model.modelName,
      pipeline,
      references,
      steps: model.steps,
      variant,
    },
  };
}

// region | Helpers

/** One prompt to render at every seed, with the style that it comes from, or `null` for a literal prompt. */
interface ResolvedPrompt {
  readonly negativePrompt: string | undefined;
  readonly prompt: string;
  readonly style: string | null;
}

/** Validates `source` and returns its prompts: one per selected style, or the literal prompt alone. */
function resolvePrompts(
  source: PromptSource,
  styles: readonly Style[],
  model: ImageModel,
): { ok: true; prompts: readonly ResolvedPrompt[] } | { ok: false; problem: string; suggestion?: string | undefined } {
  if (source.kind === 'prompt') {
    const prompt = source.prompt.trim();
    if (prompt === '') return { ok: false, problem: 'the prompt is empty; describe what to render' };
    const negativePrompt = source.negativePrompt?.trim() || undefined;
    if (negativePrompt !== undefined && !model.appliesNegativePrompt) {
      const appliers = MODELS.filter(({ appliesNegativePrompt }) => appliesNegativePrompt).map(({ id }) => id);
      return {
        ok: false,
        problem: `${model.id} ignores a negative prompt; remove negative_prompt, or use --model ${new Intl.ListFormat('en', { type: 'disjunction' }).format(appliers)}`,
      };
    }
    return {
      ok: true,
      prompts: [{ negativePrompt, prompt, style: null }],
    };
  }

  if (source.subject.trim() === '') return { ok: false, problem: 'the subject is empty; describe what to render' };
  const selected = selectStyles(source.styleNames, styles);
  if (!selected.ok) return selected;
  return {
    ok: true,
    prompts: selected.styles.map((style) => ({ ...fillTemplate(style, source.subject), style: style.name })),
  };
}

/** Resolves style names, or `all` alone, to catalogue styles, without repeats. */
function selectStyles(
  names: readonly string[],
  styles: readonly Style[],
): { ok: true; styles: readonly Style[] } | { ok: false; problem: string; suggestion?: string | undefined } {
  if (names.length === 0) {
    return { ok: false, problem: `--style is required; name one or more styles, or ${ALL_STYLES}` };
  }
  if (names.includes(ALL_STYLES)) {
    return names.every((name) => name === ALL_STYLES)
      ? { ok: true, styles }
      : { ok: false, problem: `--style ${ALL_STYLES} selects every style and cannot be combined with a style name` };
  }

  const byName = new Map(styles.map((style) => [style.name, style]));
  const selected: Style[] = [];
  const uniqueNames = new Set(names);
  for (const name of uniqueNames) {
    const style = byName.get(name);
    if (style === undefined) {
      const known = byName.keys().toArray();
      return {
        ok: false,
        problem: `--style accepts ${new Intl.ListFormat('en', { type: 'disjunction' }).format([...known, ALL_STYLES])}, not ${name}`,
        suggestion: findNearestName(name, known),
      };
    }
    selected.push(style);
  }
  return { ok: true, styles: selected };
}

// endregion | Helpers
