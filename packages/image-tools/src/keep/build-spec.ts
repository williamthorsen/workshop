import path from 'node:path';

import { stringify } from 'yaml';

import type { ReviewedImage, ReviewedRun } from '../record/parse-run-record.ts';

/** The outcome of building a spec: its YAML text, or the reason that the record cannot yield one. */
export type BuildSpecResult = { ok: true; text: string } | { ok: false; problem: string };

/**
 * Returns the YAML text of the spec that renders `image` of `run` again, for a spec file in `specDir`. Relative
 * references in the record resolve against `runDir`, and the spec states them relative to `specDir`.
 */
export function buildSpec(input: {
  image: ReviewedImage;
  run: ReviewedRun;
  runDir: string;
  specDir: string;
}): BuildSpecResult {
  const { image, run, runDir, specDir } = input;
  const { settings } = image;
  const source = buildSourceFields(run, image);
  if (!source.ok) return source;

  const references = settings.references.map((reference) => path.relative(specDir, path.resolve(runDir, reference)));
  // Keys follow the order of the spec's fields in parseSpec.
  const document = {
    image_tools_version: run.imageToolsVersion,
    model: run.modelId,
    ...source.fields,
    seeds: [image.seed],
    ...(settings.sizeFromReference || settings.width === null || settings.height === null
      ? {}
      : { size: `${settings.width}x${settings.height}` }),
    ...(references.length > 0 ? { references } : {}),
  };
  return { ok: true, text: stringify(document, { lineWidth: 0 }) };
}

// region | Helpers

/** Returns the fields that name the prompt source: the subject and the image's style, or the literal prompt. */
function buildSourceFields(
  run: ReviewedRun,
  image: ReviewedImage,
): { ok: true; fields: Record<string, unknown> } | { ok: false; problem: string } {
  if (image.style === null) {
    return {
      ok: true,
      fields: {
        prompt: image.prompt,
        ...(image.negativePrompt === null ? {} : { negative_prompt: image.negativePrompt }),
      },
    };
  }
  if (run.subject === null) {
    return { ok: false, problem: `${image.file} has the style ${image.style}, but the run states no subject` };
  }
  return { ok: true, fields: { subject: run.subject, styles: [image.style] } };
}

// endregion | Helpers
