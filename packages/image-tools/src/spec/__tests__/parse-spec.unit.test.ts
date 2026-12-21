import { describe, expect, it } from 'vitest';

import { parseSpec } from '../parse-spec.ts';

const SPEC_PATH = '/repo/art/lighthouse.render.yaml';

describe(parseSpec, () => {
  it('parses a subject spec, resolving its paths against the spec directory', () => {
    const result = parseSpec(
      [
        'image_tools_version: 0.3.0',
        'model: qwen-image-2.1-turbo',
        'subject: a lighthouse',
        'styles: [oil, noir]',
        'seeds: [1, 42]',
        'size: 1024x768',
        'references: [./scene.png, /abs/other.png]',
        'output_dir: ../renders',
      ].join('\n'),
      SPEC_PATH,
    );

    expect(result).toStrictEqual({
      ok: true,
      spec: {
        imageToolsVersion: '0.3.0',
        modelId: 'qwen-image-2.1-turbo',
        outputDir: '/repo/renders',
        references: ['/repo/art/scene.png', '/abs/other.png'],
        seeds: [1, 42],
        size: { height: 768, width: 1024 },
        source: { kind: 'subject', styleNames: ['oil', 'noir'], subject: 'a lighthouse' },
      },
    });
  });

  it('parses a literal-prompt spec and leaves absent fields undefined', () => {
    const result = parseSpec(
      ['image_tools_version: 0.3.0', 'prompt: a lighthouse at dusk', 'negative_prompt: blurry'].join('\n'),
      SPEC_PATH,
    );

    expect(result).toStrictEqual({
      ok: true,
      spec: {
        imageToolsVersion: '0.3.0',
        modelId: undefined,
        outputDir: undefined,
        references: undefined,
        seeds: undefined,
        size: undefined,
        source: { kind: 'prompt', negativePrompt: 'blurry', prompt: 'a lighthouse at dusk' },
      },
    });
  });

  it.each([
    {
      label: 'a missing version',
      lines: ['prompt: a fox'],
      problem: 'image_tools_version: is required; name the image-tools version that the spec is written for',
    },
    {
      label: 'a version that YAML reads as a number',
      lines: ['image_tools_version: 1.0', 'prompt: a fox'],
      problem:
        'image_tools_version: must be a version string, such as "0.3.0"; quote a version that YAML reads as a number',
    },
    {
      label: 'an unknown model',
      lines: ['image_tools_version: 0.3.0', 'prompt: a fox', 'model: flux'],
      problem: 'model: accepts qwen-image-2.1-turbo, z-image-turbo, or qwen-image-2512, not flux',
    },
    {
      label: 'both sources',
      lines: ['image_tools_version: 0.3.0', 'prompt: a fox', 'subject: a fox', 'styles: [oil]'],
      problem: 'subject: cannot be combined with prompt; give a subject with styles, or a literal prompt',
    },
    {
      label: 'neither source',
      lines: ['image_tools_version: 0.3.0'],
      problem: 'subject: is required unless the spec gives a literal prompt',
    },
    {
      label: 'a subject without styles',
      lines: ['image_tools_version: 0.3.0', 'subject: a fox'],
      problem: 'styles: is required with subject; name one or more styles, or all',
    },
    {
      label: 'styles with a literal prompt',
      lines: ['image_tools_version: 0.3.0', 'prompt: a fox', 'styles: [oil]'],
      problem: 'styles: applies only with subject; a literal prompt is rendered without a style',
    },
    {
      label: 'a negative prompt with a subject',
      lines: ['image_tools_version: 0.3.0', 'subject: a fox', 'styles: [oil]', 'negative_prompt: blurry'],
      problem: 'negative_prompt: applies only with prompt; with subject, each style supplies its own',
    },
    {
      label: 'an empty list',
      lines: ['image_tools_version: 0.3.0', 'subject: a fox', 'styles: []'],
      problem: 'styles: is an empty list; omit the field to take the default',
    },
    {
      label: 'a list field that is not a list',
      lines: ['image_tools_version: 0.3.0', 'prompt: a fox', 'seeds: 7'],
      problem: 'seeds: must be a list',
    },
    {
      label: 'a seed out of range',
      lines: ['image_tools_version: 0.3.0', 'prompt: a fox', 'seeds: [1, -3]'],
      problem: 'seeds[1]: a seed is an integer from 0 to 4294967295, not -3',
    },
    {
      label: 'a size off the grid',
      lines: ['image_tools_version: 0.3.0', 'prompt: a fox', 'size: 1000x1000'],
      problem: 'size: a size is WIDTHxHEIGHT in positive multiples of 32, such as 1024x768, not 1000x1000',
    },
    {
      label: 'a prompt that is not a string',
      lines: ['image_tools_version: 0.3.0', 'prompt: [a, fox]'],
      problem: 'prompt: must be a string',
    },
    {
      label: 'a reference that is not a path',
      lines: ['image_tools_version: 0.3.0', 'prompt: a fox', 'references: [3]'],
      problem: 'references[0]: must be a non-empty path',
    },
    {
      label: 'an unknown field',
      lines: ['image_tools_version: 0.3.0', 'prompt: a fox', 'steps: 20'],
      problem:
        'steps: unknown field; a spec takes image_tools_version, model, subject, styles, prompt, negative_prompt, seeds, size, references, and output_dir',
    },
  ])('rejects $label, naming the field', ({ lines, problem }) => {
    expect(parseSpec(lines.join('\n'), SPEC_PATH)).toStrictEqual({ ok: false, problems: [`${SPEC_PATH}: ${problem}`] });
  });

  it('reports every problem, not only the first', () => {
    const result = parseSpec(['prompt: a fox', 'seeds: [x]', 'size: big'].join('\n'), SPEC_PATH);

    expect(result.ok ? [] : result.problems).toHaveLength(3);
  });

  it('rejects a document that is not a mapping', () => {
    expect(parseSpec('- a fox', SPEC_PATH)).toStrictEqual({
      ok: false,
      problems: [`${SPEC_PATH}: a spec must be a mapping of field names to values`],
    });
  });

  it('reports a YAML syntax error as one problem', () => {
    const result = parseSpec('prompt: [unclosed', SPEC_PATH);

    expect(result.ok ? [] : result.problems).toStrictEqual([
      expect.stringMatching(/^\/repo\/art\/lighthouse\.render\.yaml: /),
    ]);
  });
});
