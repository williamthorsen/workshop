import { describe, expect, it } from 'vitest';

import type { Style } from '../../catalogue/read-catalogue.ts';
import { MODELS } from '../../models/models.ts';
import { buildJobs, type GenerateRequest } from '../build-jobs.ts';

const [QWEN, Z_IMAGE] = MODELS;

/** The default model, made to apply a negative prompt at its own steps and guidance. */
const APPLIES_NEGATIVE = { ...requireModel(QWEN), appliesNegativePrompt: true, guidance: 4, steps: 40 };

const STYLES: readonly Style[] = [
  { name: 'oil', negativePrompt: 'photograph', prompt: 'an oil painting of {prompt}' },
  { name: 'engraving', negativePrompt: undefined, prompt: 'an engraving of {prompt}' },
  { name: 'noir', negativePrompt: undefined, prompt: 'a noir panel of {prompt}' },
];

const REQUEST: GenerateRequest = {
  model: requireModel(QWEN),
  references: [],
  runDir: '/runs/20261124-120000Z',
  seeds: [7],
  size: undefined,
  source: { kind: 'subject', styleNames: ['oil'], subject: 'a lighthouse' },
};

describe(buildJobs, () => {
  it('builds one text-to-image job per style and seed, style-major, at the default size', () => {
    const result = build({ model: APPLIES_NEGATIVE, seeds: [1, 2], source: styled(['noir', 'oil']) });

    expect(result).toStrictEqual({
      ok: true,
      request: {
        jobs: [
          job('noir', 1, 'a noir panel of a lighthouse', null),
          job('noir', 2, 'a noir panel of a lighthouse', null),
          job('oil', 1, 'an oil painting of a lighthouse', 'photograph'),
          job('oil', 2, 'an oil painting of a lighthouse', 'photograph'),
        ],
        guidance: 4,
        model: 'qwen-image-2.1-turbo',
        modelName: 'Qwen/Qwen-Image-2.1-Turbo',
        pipeline: 'mflux.models.qwen21.variants.txt2img.qwen_image_21:QwenImage21',
        references: [],
        steps: 40,
        variant: 'txt2img',
      },
    });
  });

  it('drops the negative prompt for a model that does not apply one', () => {
    const result = build({});

    expect(result.ok && result.request.jobs.map(({ negativePrompt }) => negativePrompt)).toStrictEqual([null]);
  });

  it("takes the model's steps and guidance", () => {
    const result = build({ model: requireModel(Z_IMAGE) });

    expect(result.ok && result.request).toMatchObject({ guidance: 0, steps: 9 });
  });

  it('selects every style in catalogue order for all', () => {
    const result = build({ source: styled(['all']) });

    expect(result.ok && result.request.jobs.map(({ style }) => style)).toStrictEqual(['oil', 'engraving', 'noir']);
  });

  it('renders a repeated style or seed once', () => {
    const result = build({ seeds: [3, 3], source: styled(['oil', 'oil']) });

    expect(result.ok && result.request.jobs.map(({ output }) => output)).toStrictEqual([
      '/runs/20261124-120000Z/oil-3.png',
    ]);
  });

  it('routes references to the edit variant and leaves the size to it when --size is absent', () => {
    const result = build({ references: ['/in/a.png', '/in/b.png'] });

    expect(result.ok && result.request).toMatchObject({
      jobs: [{ height: null, width: null }],
      pipeline: 'mflux.models.qwen21.variants.edit.qwen_image_21_edit:QwenImage21Edit',
      references: ['/in/a.png', '/in/b.png'],
      variant: 'edit',
    });
  });

  it('passes an explicit size to the edit variant', () => {
    const result = build({ references: ['/in/a.png'], size: { height: 768, width: 1024 } });

    expect(result.ok && result.request.jobs[0]).toMatchObject({ height: 768, width: 1024 });
  });

  it.each([
    {
      label: 'an empty subject',
      overrides: { source: styled(['oil'], '  ') },
      problem: 'the subject is empty; describe what to render',
    },
    {
      label: 'no style',
      overrides: { source: styled([]) },
      problem: '--style is required; name one or more styles, or all',
    },
    {
      label: 'all with a style name',
      overrides: { source: styled(['all', 'oil']) },
      problem: '--style all selects every style and cannot be combined with a style name',
    },
    {
      label: 'an unknown style',
      overrides: { source: styled(['oyl']) },
      problem: '--style accepts oil, engraving, noir, or all, not oyl',
    },
    {
      label: 'references with a model that lacks an edit variant',
      overrides: { model: requireModel(Z_IMAGE), references: ['/in/a.png'] },
      problem: 'z-image-turbo has no edit variant, so it takes no --reference; use --model qwen-image-2.1-turbo',
    },
    {
      label: 'more references than the edit variant takes',
      overrides: { references: Array.from({ length: 11 }, (_, index) => `/in/${index}.png`) },
      problem: 'qwen-image-2.1-turbo takes at most 10 references, not 11',
    },
    {
      label: 'a reference that does not exist',
      overrides: { references: ['/in/a.png', '/in/absent.png'] },
      problem: '--reference /in/absent.png: file not found',
    },
  ])('rejects $label', ({ overrides, problem }) => {
    const result = build(overrides);

    expect(result.ok ? undefined : result.problem).toBe(problem);
  });

  it('builds one job per seed from a literal prompt, verbatim, without a style', () => {
    const result = build({
      model: APPLIES_NEGATIVE,
      seeds: [1, 2],
      source: { kind: 'prompt', negativePrompt: 'blurry\n', prompt: '  a lighthouse at dusk, oil on canvas ' },
    });

    expect(result.ok && result.request.jobs).toStrictEqual([
      { ...job('prompt', 1, 'a lighthouse at dusk, oil on canvas', 'blurry'), style: null },
      { ...job('prompt', 2, 'a lighthouse at dusk, oil on canvas', 'blurry'), style: null },
    ]);
  });

  it('treats an empty negative prompt as absent, even for a model that ignores one', () => {
    const result = build({ source: { kind: 'prompt', negativePrompt: ' ', prompt: 'a fox' } });

    expect(result.ok && result.request.jobs.map(({ negativePrompt }) => negativePrompt)).toStrictEqual([null]);
  });

  it.each([
    {
      label: 'an empty literal prompt',
      overrides: { source: { kind: 'prompt', negativePrompt: undefined, prompt: ' ' } },
      problem: 'the prompt is empty; describe what to render',
    },
    {
      label: 'a negative prompt for a model that ignores one',
      overrides: { source: { kind: 'prompt', negativePrompt: 'blurry', prompt: 'a fox' } },
      problem: 'qwen-image-2.1-turbo ignores a negative prompt; remove negative_prompt, or use --model qwen-image-2512',
    },
  ] satisfies Array<{ label: string; overrides: Partial<GenerateRequest>; problem: string }>)(
    'rejects $label',
    ({ overrides, problem }) => {
      const result = build(overrides);

      expect(result.ok ? undefined : result.problem).toBe(problem);
    },
  );

  it('suggests the nearest style for a misspelt one', () => {
    const result = build({ source: styled(['oyl']) });

    expect(result.ok ? undefined : result.suggestion).toBe('oil');
  });
});

// region | Helpers

/** Builds jobs for `REQUEST` with `overrides`, treating every reference but one named `absent` as present. */
function build(overrides: Partial<GenerateRequest>): ReturnType<typeof buildJobs> {
  return buildJobs({ ...REQUEST, ...overrides }, STYLES, (filePath) => !filePath.includes('absent'));
}

/** Returns the default-size text-to-image job that `REQUEST` produces for one style and seed. */
function job(style: string, seed: number, prompt: string, negativePrompt: string | null): object {
  return {
    height: 1024,
    negativePrompt,
    output: `/runs/20261124-120000Z/${style}-${seed}.png`,
    prompt,
    seed,
    style,
    width: 1024,
  };
}

/** Narrows a model taken from the registry by position. */
function requireModel(model: (typeof MODELS)[number] | undefined): (typeof MODELS)[number] {
  if (model === undefined) throw new Error('The registry lacks the model under test.');
  return model;
}

/** Returns a subject source with the given style names, for `REQUEST`'s subject unless `subject` is given. */
function styled(styleNames: readonly string[], subject = 'a lighthouse'): GenerateRequest['source'] {
  return { kind: 'subject', styleNames, subject };
}

// endregion | Helpers
