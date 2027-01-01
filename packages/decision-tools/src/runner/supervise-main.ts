import { spawn } from 'node:child_process';
import { appendFileSync, closeSync, openSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

import { isRecord } from '@williamthorsen/toolbelt.objects';

import type { ServerCommand } from './build-server-command.ts';
import { FOOTPRINT_EFFECTS, signalProcess } from './node-effects.ts';
import { sampleFootprint } from './sample-footprint.ts';
import { writeServerState } from './server-state.ts';
import { type SpawnedServer, superviseServer, type SupervisorSpec } from './supervise.ts';

// The detached supervisor process that `thor-decide start` spawns, with its spec as the one argument
const spec: unknown = JSON.parse(process.argv[2] ?? 'null');
if (!isSupervisorSpec(spec)) {
  process.stderr.write('decision-tools supervisor: the spec argument is missing or invalid\n');
  process.exit(2);
}

await superviseServer(spec, {
  pid: process.pid,
  now: () => new Date(),
  sleep: (ms) => sleep(ms),
  spawnServer: (command) => spawnServer(command, spec.logFile),
  sampleFootprint: (pgid) => sampleFootprint(pgid, FOOTPRINT_EFFECTS),
  writeState: (state) => writeServerState(spec.stateFile, state),
  onTerminate: (callback) => process.on('SIGTERM', callback),
  log: (line) => appendFileSync(spec.logFile, `[${new Date().toISOString()}] ${line}\n`),
});
process.exit(0);

// region | Helpers

/** Returns true when `value` has the fields of a supervisor spec. */
function isSupervisorSpec(value: unknown): value is SupervisorSpec {
  if (!isRecord(value) || !isRecord(value['server'])) return false;
  const server = value['server'];
  return (
    typeof server['command'] === 'string' &&
    Array.isArray(server['args']) &&
    server['args'].every((arg) => typeof arg === 'string') &&
    isRecord(server['env']) &&
    Object.values(server['env']).every((entry) => typeof entry === 'string') &&
    typeof value['stateFile'] === 'string' &&
    typeof value['logFile'] === 'string' &&
    typeof value['model'] === 'string' &&
    typeof value['port'] === 'number' &&
    typeof value['endpoint'] === 'string' &&
    typeof value['memoryCeilingBytes'] === 'number'
  );
}

/** Spawns the server as the leader of its own process group, with its output appended to the server log. */
function spawnServer(command: ServerCommand, logFile: string): SpawnedServer {
  const logFd = openSync(logFile, 'a');
  const child = spawn(command.command, command.args, {
    detached: true,
    env: { ...process.env, ...command.env },
    stdio: ['ignore', logFd, logFd],
  });
  closeSync(logFd);
  const exited = new Promise<number | null>((resolve) => {
    child.on('error', (error) => {
      appendFileSync(logFile, `the server did not start: ${error.message}\n`);
      resolve(null);
    });
    child.on('exit', (code) => resolve(code));
  });
  const pid = child.pid ?? -1;
  return { pid, exited, signal: (signal) => signalProcess(-pid, signal) };
}

// endregion | Helpers
