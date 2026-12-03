import path from 'node:path';

import type { ServerProcess } from '../voice-server.ts';
import { buildHuggingFaceEnv, formatVenvPython } from './plan-install.ts';

/**
 * The most memory that MLX keeps cached for reuse. mlx-audio does not clear MLX's cache after a generation, and the
 * default limit is MLX's whole memory limit, so without a cap the server grows with every request until the machine
 * runs out of memory.
 */
const MLX_CACHE_LIMIT_BYTES = 2 ** 30;

/** The only address on which the server listens. */
export const SERVER_HOST = '127.0.0.1';

/** Python that caps MLX's cache, then runs mlx-audio's server as `python -m mlx_audio.server` would. */
const SERVER_PRELUDE = [
  'import runpy',
  'import mlx.core as mx',
  `mx.set_cache_limit(${MLX_CACHE_LIMIT_BYTES})`,
  "runpy.run_module('mlx_audio.server', run_name='__main__', alter_sys=True)",
].join('\n');

/**
 * Returns the mlx-audio speech server for the install under `home`, listening on `port` on loopback alone, with MLX's
 * cache capped and Hugging Face's offline mode on so that it never fetches a model.
 */
export function buildServerLaunch(home: string, port: number): ServerProcess {
  const baseUrl = `http://${SERVER_HOST}:${port}`;
  const logsDir = path.join(home, 'logs');

  return {
    command: formatVenvPython(home),
    args: [
      '-c',
      SERVER_PRELUDE,
      '--host',
      SERVER_HOST,
      '--port',
      String(port),
      '--log-dir',
      logsDir,
      // Narrow the server's default of every origin, so that a web page cannot call it.
      '--allowed-origins',
      baseUrl,
    ],
    baseUrl,
    env: { ...buildHuggingFaceEnv(home), HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1' },
    logPath: path.join(logsDir, 'server.log'),
  };
}
