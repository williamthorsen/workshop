import type { ReviewedImage, ReviewedRun } from '../record/parse-run-record.ts';

/** Returns a 1024x1024 text-to-image record of `style` and `seed`, named as `generate` names it. */
export function buildImageFixture(style: string | null, seed: number): ReviewedImage {
  return {
    file: `${style ?? 'prompt'}-${seed}.png`,
    negativePrompt: null,
    prompt: `a fox in the snow, ${style ?? 'as written'}`,
    seed,
    settings: { height: 1024, references: [], sizeFromReference: false, variant: 'txt2img', width: 1024 },
    style,
  };
}

/**
 * Returns a rendered run of a fox in two styles with two seeds each, in job order; `overrides` replaces any of its
 * fields.
 */
export function buildRecordFixture(overrides: Partial<ReviewedRun> = {}): ReviewedRun {
  return {
    createdAt: '2026-11-24T12:34:56.789Z',
    dryRun: false,
    failure: null,
    images: [
      buildImageFixture('oil', 1),
      buildImageFixture('oil', 2),
      buildImageFixture('engraving', 1),
      buildImageFixture('engraving', 2),
    ],
    imageToolsVersion: '9.9.9',
    modelId: 'z-image-turbo',
    subject: 'a fox in the snow',
    ...overrides,
  };
}
