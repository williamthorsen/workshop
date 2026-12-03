import { describe, expect, it } from 'vitest';

import { buildServerLaunch } from '../build-server-launch.ts';

describe(buildServerLaunch, () => {
  const launch = buildServerLaunch('/voice', 4321);

  it("runs mlx-audio's server from the virtual environment, bound to 127.0.0.1 on the given port", () => {
    expect(launch.command).toBe('/voice/venv/bin/python');
    expect(launch.args.slice(2, 6)).toStrictEqual(['--host', '127.0.0.1', '--port', '4321']);
    expect(launch.baseUrl).toBe('http://127.0.0.1:4321');
  });

  it("caps MLX's cache at 1 GiB before it runs mlx-audio's server module as the main module", () => {
    const [flag, prelude = ''] = launch.args;

    expect(flag).toBe('-c');
    const capAt = prelude.indexOf('mx.set_cache_limit(1073741824)');
    const runAt = prelude.indexOf("runpy.run_module('mlx_audio.server', run_name='__main__'");
    expect(capAt).toBeGreaterThanOrEqual(0);
    expect(runAt).toBeGreaterThan(capAt);
  });

  it("turns on Hugging Face's offline mode and keeps its caches under the install location", () => {
    expect(launch.env).toStrictEqual({ HF_HOME: '/voice/hf', HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1' });
  });

  it('keeps the logs under the install location and allows only its own origin', () => {
    expect(launch.args).toContain('/voice/logs');
    expect(launch.args.slice(-2)).toStrictEqual(['--allowed-origins', 'http://127.0.0.1:4321']);
    expect(launch.logPath).toBe('/voice/logs/server.log');
  });
});
