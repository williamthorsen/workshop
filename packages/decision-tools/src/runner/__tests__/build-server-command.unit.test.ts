import { describe, expect, it } from 'vitest';

import { CATALOGUE } from '../../catalogue/catalogue.ts';
import { DEFAULT_CONFIG } from '../../config/read-config.ts';
import { buildServerCommand } from '../build-server-command.ts';

describe(buildServerCommand, () => {
  const entry = CATALOGUE['openjev-mlx-4bit'];
  if (entry === undefined) throw new Error('The catalogue lacks openjev-mlx-4bit.');
  const command = buildServerCommand({
    config: DEFAULT_CONFIG,
    entry,
    helperDir: '/hf/helper',
    modelDir: '/hf/model',
    workerPath: '/pkg/worker/serve.py',
  });

  it('runs the worker through uv with every pinned package and the configured bounds', () => {
    expect(command.command).toBe('uv');
    expect(command.args).toStrictEqual([
      'run',
      '--no-project',
      '--python',
      '3.12',
      ...entry.packages.flatMap((requirement) => ['--with', requirement]),
      'python',
      '/pkg/worker/serve.py',
      '--cache-limit-gib',
      '2',
      '--memory-limit-gib',
      '24',
      '--max-state-chars',
      '12000',
      '/hf/helper/helper/shim_mlx.py',
      '--helper',
      '/hf/helper/helper/shim.py',
      '--model',
      '/hf/model',
      '--port',
      '8765',
    ]);
  });

  it('substitutes the model directory into the environment', () => {
    expect(command.env).toMatchObject({ TOKENIZER: '/hf/model', SHIM_MODEL: '/hf/model', READOUT_TARGETED: '1' });
  });
});
