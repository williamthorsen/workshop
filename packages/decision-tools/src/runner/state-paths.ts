import path from 'node:path';

/** Returns the directory of the runner's state file and server log, honouring `XDG_STATE_HOME`. */
export function resolveStateDir(env: Readonly<Record<string, string | undefined>>, homeDir: string): string {
  const stateHome = env['XDG_STATE_HOME'];
  const base =
    stateHome !== undefined && path.isAbsolute(stateHome) ? stateHome : path.join(homeDir, '.local', 'state');
  return path.join(base, 'decision-tools');
}

/** Returns the paths of the state file and the server log in `stateDir`. */
export function resolveStatePaths(stateDir: string): StatePaths {
  return { stateFile: path.join(stateDir, 'server.json'), logFile: path.join(stateDir, 'server.log') };
}

/** Where the runner records the running server and writes its output. */
export interface StatePaths {
  readonly stateFile: string;
  readonly logFile: string;
}
