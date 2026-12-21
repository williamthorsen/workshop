import { describe, expect, it } from 'vitest';

import type { ReviewedImage } from '../../record/parse-run-record.ts';
import { parseSpec } from '../../spec/parse-spec.ts';
import { buildImageFixture, buildRecordFixture } from '../../test-utils/build-record-fixture.ts';
import { buildSpec } from '../build-spec.ts';

const SPEC_PATH = '/repo/assets/hero.render.yaml';

describe(buildSpec, () => {
  it('states a styled image as the subject and its one style, which parseSpec reads back', () => {
    const run = buildRecordFixture({ imageToolsVersion: '1.0' });
    const image = buildImageFixture('oil', 2);

    const result = buildSpec({ image, run, runDir: '/runs/1', specDir: '/repo/assets' });

    expect(result).toStrictEqual({
      ok: true,
      text: 'image_tools_version: "1.0"\nmodel: z-image-turbo\nsubject: a fox in the snow\nstyles:\n  - oil\nseeds:\n  - 2\nsize: 1024x1024\n',
    });
    expect(parseText(result)).toStrictEqual({
      ok: true,
      spec: {
        imageToolsVersion: '1.0',
        modelId: 'z-image-turbo',
        outputDir: undefined,
        references: undefined,
        seeds: [2],
        size: { height: 1024, width: 1024 },
        source: { kind: 'subject', styleNames: ['oil'], subject: 'a fox in the snow' },
      },
    });
  });

  it('states a literal-prompt image as its prompt and negative prompt, without folding a long prompt', () => {
    const prompt = `${'a lighthouse, '.repeat(20)}storm: night # no comment`;
    const image = { ...buildImageFixture(null, 7), negativePrompt: 'blurry', prompt };
    const run = buildRecordFixture({ images: [image], modelId: 'qwen-image-2512', subject: null });

    const result = buildSpec({ image, run, runDir: '/runs/1', specDir: '/repo/assets' });

    const parsed = parseText(result);
    expect(parsed.ok ? parsed.spec.source : undefined).toStrictEqual({
      kind: 'prompt',
      negativePrompt: 'blurry',
      prompt,
    });
  });

  it('omits the size that the edit variant derived, and states references relative to the spec', () => {
    const image: ReviewedImage = {
      ...buildImageFixture('oil', 1),
      settings: {
        height: 768,
        references: ['/repo/sketches/scene.png', 'local.png'],
        sizeFromReference: true,
        variant: 'edit',
        width: 1152,
      },
    };
    const run = buildRecordFixture({ images: [image], modelId: 'qwen-image-2.1-turbo' });

    const result = buildSpec({ image, run, runDir: '/runs/1', specDir: '/repo/assets' });

    const parsed = parseText(result);
    expect(parsed.ok ? [parsed.spec.size, parsed.spec.references] : undefined).toStrictEqual([
      undefined,
      ['/repo/sketches/scene.png', '/runs/1/local.png'],
    ]);
    expect(result.ok ? result.text : '').toContain('references:\n  - ../sketches/scene.png\n');
  });

  it('refuses a styled image of a run that states no subject', () => {
    const run = buildRecordFixture({ subject: null });

    expect(buildSpec({ image: buildImageFixture('oil', 1), run, runDir: '/runs/1', specDir: '/repo' })).toStrictEqual({
      ok: false,
      problem: 'oil-1.png has the style oil, but the run states no subject',
    });
  });
});

// region | Helpers

/** Parses the text of a built spec as though it were the file at `SPEC_PATH`. */
function parseText(result: ReturnType<typeof buildSpec>): ReturnType<typeof parseSpec> {
  if (!result.ok) throw new Error(`The spec was not built: ${result.problem}`);
  return parseSpec(result.text, SPEC_PATH);
}

// endregion | Helpers
