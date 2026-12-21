import { readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { createTextBuffer } from '@williamthorsen/toolbelt.cli/candidate';
import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import type { RenderJob, WorkerRequest } from '../../jobs/build-jobs.ts';
import { run } from '../run.ts';
import { buildRunEffects } from '../test-utils/build-run-effects.ts';
import { createFakeWorker } from '../test-utils/create-fake-worker.ts';

describe('thor-image keep, then generate --spec', () => {
  it.each([
    {
      label: 'a styled image',
      args: ['a lighthouse', '--style', 'oil', '--style', 'noir', '--seed', '3', '--size', '1024x768'],
      files: {},
      kept: 'noir-3.png',
    },
    {
      label: 'a literal-prompt image of a model that applies a negative prompt',
      args: ['--spec', 'in/prompt.render.yaml'],
      files: {
        'in/prompt.render.yaml': [
          "image_tools_version: '9.9.9'",
          'model: qwen-image-2512',
          'prompt: a lighthouse at dusk, engraved',
          'negative_prompt: colour',
          'seeds: [5]',
          '',
        ].join('\n'),
      },
      kept: 'prompt-5.png',
    },
    {
      label: 'an edit-variant image whose size came from the reference',
      args: ['the same scene', '--style', 'watercolor', '--seed', '9', '--reference', 'in/scene.png'],
      files: { 'in/scene.png': 'png' },
      kept: 'watercolor-9.png',
    },
  ])('reproduces $label', async ({ args, files, kept }) => {
    using tree = createTempTree(files);

    const first = await renderRun(tree, [...args, '--output-dir', 'runs']);
    const keepResult = await runWithArgs(tree, ['keep', path.join(first.runDir, kept), '--to', 'assets'], {});
    expect(keepResult).toMatchObject({ exitCode: 0, stderr: '' });
    const second = await renderRun(tree, [
      '--spec',
      `assets/${path.basename(kept, '.png')}.render.yaml`,
      '--output-dir',
      'again',
    ]);

    expect(describeRender(second.request, kept)).toStrictEqual(describeRender(first.request, kept));
  });
});

// region | Helpers

/** States the fields of `request` and of its job for `file` on which the rendered pixels depend. */
function describeRender(request: WorkerRequest, file: string): unknown {
  const job = request.jobs.find((candidate) => path.basename(candidate.output) === file);
  if (job === undefined) throw new Error(`The request lacks a job for ${file}.`);
  const { output: _output, ...rendered }: RenderJob = job;
  const { guidance, model, modelName, pipeline, references, steps, variant } = request;
  return { guidance, job: rendered, model, modelName, pipeline, references, steps, variant };
}

/**
 * Runs `generate` with `args` and a fake worker, writes a file for each image that the worker reports, and returns
 * the request and the run directory.
 */
async function renderRun(tree: TempTree, args: string[]): Promise<{ request: WorkerRequest; runDir: string }> {
  const worker = createFakeWorker();
  const result = await runWithArgs(tree, ['generate', ...args], { runWorker: worker.runWorker });
  const [request] = worker.requests;
  if (result.exitCode !== 0 || request === undefined) throw new Error(`generate failed: ${result.stderr}`);
  for (const job of request.jobs) writeFileSync(job.output, 'png');
  const parent = path.dirname(path.dirname(request.jobs[0]?.output ?? ''));
  const [runName] = readdirSync(parent);
  return { request, runDir: path.join(parent, runName ?? '') };
}

/** Runs `thor-image` with `args` in `tree`, collecting each stream. */
async function runWithArgs(
  tree: TempTree,
  args: string[],
  overrides: Parameters<typeof buildRunEffects>[0],
): Promise<{ exitCode: number; stderr: string; stdout: string }> {
  const stdout = createTextBuffer();
  const stderr = createTextBuffer();
  const exitCode = await run(args, buildRunEffects({ cwd: tree.resolve('.'), ...overrides }), { stderr, stdout });
  return { exitCode, stderr: stderr.text, stdout: stdout.text };
}

// endregion | Helpers
