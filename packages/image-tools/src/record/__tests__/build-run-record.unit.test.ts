import { describe, expect, it } from 'vitest';

import type { WorkerRequest } from '../../jobs/build-jobs.ts';
import { MODELS } from '../../models/models.ts';
import { buildRunRecord } from '../build-run-record.ts';

const [MODEL] = MODELS;

const REQUEST: WorkerRequest = {
  jobs: [
    {
      height: null,
      negativePrompt: null,
      output: '/run/oil-1.png',
      prompt: 'oil of a fox',
      seed: 1,
      style: 'oil',
      width: null,
    },
    {
      height: null,
      negativePrompt: 'photo',
      output: '/run/noir-1.png',
      prompt: 'noir of a fox',
      seed: 1,
      style: 'noir',
      width: null,
    },
  ],
  guidance: 1,
  model: 'qwen-image-2.1-turbo',
  modelName: 'Qwen/Qwen-Image-2.1-Turbo',
  pipeline: 'mflux.models.qwen21.variants.edit.qwen_image_21_edit:QwenImage21Edit',
  references: ['/in/scene.png'],
  steps: 8,
  variant: 'edit',
};

describe(buildRunRecord, () => {
  it("records a dry run with the request's steps and guidance, and the size left to the model", () => {
    const record = build({ failure: undefined, mfluxVersion: '0.24.0', rendered: undefined });

    expect(record).toMatchObject({
      dryRun: true,
      failure: null,
      imageToolsVersion: '1.2.3',
      images: [{ file: 'oil-1.png' }, { file: 'noir-1.png' }],
      spec: '/specs/fox.yaml',
    });
    expect(record.images[0]?.settings).toStrictEqual({
      guidance: 1,
      height: null,
      references: ['/in/scene.png'],
      sizeFromReference: true,
      steps: 8,
      variant: 'edit',
      width: null,
    });
  });

  it('records the size and steps that the worker reported, and the job that failed', () => {
    const record = build({
      failure: { index: 1, message: 'image 2 failed: out of memory' },
      mfluxVersion: '0.24.1',
      rendered: [{ event: 'rendered', height: 768, index: 0, steps: 6, width: 1152 }],
    });

    expect(record).toMatchObject({
      dryRun: false,
      failure: { message: 'image 2 failed: out of memory', seed: 1, style: 'noir' },
      images: [{ mfluxVersion: '0.24.1', settings: { guidance: 1, height: 768, steps: 6, width: 1152 }, style: 'oil' }],
    });
    expect(record.images).toHaveLength(1);
  });

  it('records the size as derived from the reference in a rendered run whose request states no size', () => {
    const record = build({
      failure: undefined,
      mfluxVersion: '0.24.0',
      rendered: [{ event: 'rendered', height: 768, index: 0, steps: 8, width: 1152 }],
    });

    expect(record.images[0]?.settings.sizeFromReference).toBe(true);
  });

  it('records the size as requested when the request states one', () => {
    const sized: WorkerRequest = {
      ...REQUEST,
      jobs: REQUEST.jobs.map((job) => ({ ...job, height: 768, width: 1024 })),
    };

    const record = build({ failure: undefined, mfluxVersion: '0.24.0', rendered: undefined }, sized);

    expect(record.images.map((image) => image.settings.sizeFromReference)).toStrictEqual([false, false]);
  });
});

// region | Helpers

/** Builds the record of `request`, by default `REQUEST`, with the given outcome. */
function build(
  outcome: Parameters<typeof buildRunRecord>[0]['outcome'],
  request: WorkerRequest = REQUEST,
): ReturnType<typeof buildRunRecord> {
  if (MODEL === undefined) throw new Error('The registry lacks a model.');
  return buildRunRecord({
    createdAt: new Date('2026-11-24T12:00:00Z'),
    imageToolsVersion: '1.2.3',
    model: MODEL,
    outcome,
    request,
    runDir: '/run',
    spec: '/specs/fox.yaml',
    subject: 'a fox',
  });
}

// endregion | Helpers
