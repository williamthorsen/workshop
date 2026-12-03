import path from 'node:path';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it, vi } from 'vitest';

import type { VoiceConfig } from '../../config/read-machine-config.ts';
import { readProfileSources } from '../build-voice-profile.ts';
import { formatModelDir } from '../mlx-audio/format-model-dir.ts';
import { MLX_AUDIO_VERSION } from '../mlx-audio/plan-install.ts';
import { performVoiceSetup } from '../perform-voice-setup.ts';

const MODEL = 'org/model';

describe(performVoiceSetup, () => {
  it('refuses a model too large for the memory before it runs anything or starts the server', async () => {
    using tree = createTempTree({ 'reference.m4a': 'audio', 'reference.txt': 'Hello.' });
    const voice: VoiceConfig = {
      home: tree.resolve('voice'),
      model: MODEL,
      referenceAudio: tree.resolve('reference.m4a'),
      referenceTranscript: tree.resolve('reference.txt'),
      sampling: {},
    };
    // Mark every step done, so that setup reaches the check without running a program.
    tree.write('voice/venv/bin/python', '');
    tree.write(path.relative(tree.dir, path.join(formatModelDir(voice.home, MODEL), 'weights.safetensors')), 'x');
    tree.write('voice/profile/profile.json', '{}');
    const profile = readProfileSources(voice);
    tree.write(
      'voice/state.json',
      JSON.stringify({ schemaVersion: 1, mlxAudio: MLX_AUDIO_VERSION, model: MODEL, profile }),
    );
    const run = vi.fn();

    const outcome = await performVoiceSetup({ voice }, { report: () => {}, run, totalMemoryBytes: 2 ** 30 });

    expect(outcome).toStrictEqual({
      ok: false,
      message: expect.stringMatching(
        /^org\/model needs an estimated 2\.7 GiB to load, more than this machine's 1\.0 GiB/,
      ),
    });
    expect(run).not.toHaveBeenCalled();
  });
});
